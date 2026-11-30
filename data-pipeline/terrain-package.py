"""Bake an ArcGIS USGS 3DEP Float32 elevation export into independently loadable tiles."""
import argparse
import hashlib
import json
from pathlib import Path
from PIL import Image
import numpy as np

BOUNDS = [-83.767,42.26,-83.721,42.294]
SOURCE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"
SIZE, STEP = 1024, 256


def bake(tiff, response, output):
    meta=json.loads(response.read_text())
    extent=meta["extent"]
    if extent["spatialReference"]["wkid"] != 4326 or [extent[k] for k in ("xmin","ymin","xmax","ymax")] != BOUNDS:
        raise ValueError("Unexpected response bounds or CRS")
    a=np.asarray(Image.open(tiff))
    if a.shape != (SIZE,SIZE) or a.dtype != np.float32 or not np.all(np.isfinite(a)) or a.min()<=-3000 or a.max()>=3200:
        raise ValueError("Invalid metre-valued elevation band")
    output.mkdir(parents=True,exist_ok=True)
    manifest={"version":1,"source":SOURCE,"license":"US government public domain","bounds":BOUNDS,
              "size":SIZE,"chunk":STEP,"encoding":"Little-endian int16 decimetres, cell-centred WGS84 grid",
              "inputSha256":hashlib.sha256(tiff.read_bytes()).hexdigest(),
              "exportParameters":{"bbox":",".join(map(str,BOUNDS)),"bboxSR":4326,"imageSR":4326,"adjustAspectRatio":False,"size":"1024,1024","format":"tiff","pixelType":"F32","renderingRule":{"rasterFunction":"None"},"interpolation":"RSP_BilinearInterpolation"},
              "minMeters":round(float(a.min()),2),"maxMeters":round(float(a.max()),2),"tiles":{}}
    for iy in range(SIZE//STEP):
        for ix in range(SIZE//STEP):
            data=np.rint(10*a[iy*STEP:(iy+1)*STEP,ix*STEP:(ix+1)*STEP]).astype("<i2").tobytes()
            key=f"{ix}-{iy}"
            filename=f"{key}.{hashlib.sha256(data).hexdigest()[:12]}.bin"
            (output/filename).write_bytes(data);manifest["tiles"][key]=filename
    (output/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")


if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("tiff","response","output"):p.add_argument(key,type=Path)
    args=p.parse_args();bake(args.tiff,args.response,args.output)

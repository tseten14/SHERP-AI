"""Download all effective NFHL polygons intersecting the Ann Arbor envelope."""
import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import urlencode

URL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query"


def query(**params):
    data = json.loads(subprocess.check_output(
        ["curl", "-fLsS", "--retry", "3", "--retry-all-errors", "--max-time", "45", URL + "?" + urlencode(params)]))
    if "error" in data:
        raise ValueError(data["error"])
    return data


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    area = dict(where="1=1", geometry="-83.835,42.205,-83.645,42.345",
                geometryType="esriGeometryEnvelope", inSR=4326, spatialRel="esriSpatialRelIntersects")
    count = query(f="json", returnCountOnly="true", **area)["count"]
    features = []
    while len(features) < count:
        page = query(f="geojson", outSR=4326, geometryPrecision=6, maxAllowableOffset=0.000005,
                     resultOffset=len(features), resultRecordCount=150, orderByFields="OBJECTID",
                     outFields="GlobalID,DFIRM_ID,VERSION_ID,FLD_AR_ID,ZONE_SUBTY,FLD_ZONE,SOURCE_CIT,SFHA_TF", **area)
        if not page.get("features"):
            raise ValueError("Incomplete FEMA response")
        features.extend(page["features"])
    if count == 0 or len({f["properties"]["GlobalID"] for f in features}) != count:
        raise ValueError("Missing or repeated FEMA records")
    args.out.write_text(json.dumps({"type": "FeatureCollection", "features": features}))


if __name__ == "__main__":
    main()

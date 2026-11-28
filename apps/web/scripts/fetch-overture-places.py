"""Fetch only intersecting public Places partitions and row groups for the city."""
import argparse
import json
import subprocess
from pathlib import Path

from shapely import from_wkb
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.parquet as pq
from pyarrow.fs import S3FileSystem


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("release")
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    url = f"https://stac.overturemaps.org/{args.release}/collections.parquet"
    index = pq.read_table(pa.BufferReader(subprocess.check_output(
        ["curl", "--fail", "--silent", "--show-error", "--location", "--retry", "3", url])))
    west, south, east, north = -83.835, 42.205, -83.645, 42.345
    bounds = ((pc.field("bbox", "xmin") <= east) & (pc.field("bbox", "xmax") >= west)
              & (pc.field("bbox", "ymin") <= north) & (pc.field("bbox", "ymax") >= south))
    files = index.filter((pc.field("collection") == "place") & bounds)["assets"].to_pylist()
    paths = [f["aws"]["alternate"]["s3"]["href"].removeprefix("s3://") for f in files]
    if not paths:
        raise ValueError("Release index has no Ann Arbor Places partition")
    data = ds.dataset(paths, filesystem=S3FileSystem(region="us-west-2", anonymous=True), format="parquet")
    columns = ["id", "names", "geometry", "confidence", "sources", "addresses", "websites", "version",
               "basic_category", "taxonomy", "operating_status", "categories"]
    rows = data.to_table(filter=bounds, columns=[c for c in columns if c in data.schema.names]).to_pylist()
    for row in rows:
        point = from_wkb(row.pop("geometry"))
        row["coordinates"] = [point.x, point.y]
    if not rows:
        raise ValueError("No Places records returned")
    args.out.write_text(json.dumps({"release": args.release, "places": rows}, default=str))


if __name__ == "__main__":
    main()

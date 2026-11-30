"""Extract 2025 federal bridge inventory reference points from the Michigan release."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

SOURCE = "https://www.fhwa.dot.gov/bridge/nbi/2025/delimited/MI25.txt"
BOUNDS = (-83.835, 42.205, -83.645, 42.345)


def degrees(value):
    # FHWA items 16/17 encode degrees, minutes and hundredths of seconds.
    raw = int(value)
    deg, fraction = divmod(raw, 1_000_000)
    minutes, ticks = divmod(fraction, 10_000)
    if minutes >= 60 or ticks >= 6000 or deg > 180:
        raise ValueError(f"Invalid packed DMS coordinate {value!r}")
    return deg + minutes / 60 + ticks / 360_000


def extract(path):
    west, south, east, north = BOUNDS
    by_id = {}
    with path.open(encoding="latin-1", newline="") as handle:
        for row in csv.DictReader(handle, quotechar="'"):
            if int(row["STATE_CODE_001"]) != 26 or int(row["COUNTY_CODE_003"]) != 161:
                continue
            lon, lat = -degrees(row["LONG_017"]), degrees(row["LAT_016"])
            if not (west <= lon <= east and south <= lat <= north):
                continue
            ident = row["STRUCTURE_NUMBER_008"].strip()
            if not ident or ident in by_id:
                raise ValueError(f"Missing or duplicate Michigan structure ID {ident!r}")
            by_id[ident] = {
                "id": ident, "at": [round(lon, 8), round(lat, 8)],
                "facility": row["FACILITY_CARRIED_007"].strip(),
                "crosses": row["FEATURES_DESC_006A"].strip(),
                "kind": "culvert" if row["STRUCTURE_TYPE_043B"].strip() == "19" else "bridge",
                "lengthM": float(row["STRUCTURE_LEN_MT_049"]),
            }
    if not by_id:
        raise ValueError("No records found within the archive extent")
    return {"publisher": "Federal Highway Administration", "year": 2025,
            "license": "U.S. Government public domain", "source": SOURCE,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "bounds": list(BOUNDS),
            "records": [by_id[key] for key in sorted(by_id)]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help=f"Michigan delimited release from {SOURCE}")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = extract(args.csv)
    args.output.write_text(json.dumps(result, separators=(",", ":")) + "\n")
    print(f"{len(result['records'])} inventory points")

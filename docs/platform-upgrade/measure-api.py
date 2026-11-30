"""Compare successful and rejected read-only queries against two SherpAI servers."""

import argparse
import json
import math
import statistics
import time
import urllib.error
import urllib.request

CASES = [
    ("/api/map/city", 200),
    ("/api/map/city?q=michigan", 200),
    ("/api/map/city?q=x", 400),
    ("/api/map/city?bbox=-83.75,42.275,-83.74,42.284", 200),
    ("/api/map/city?bbox=0,0,0,0", 400),
    ("/api/realworld/world?center=-83.743,42.281&radius=500", 200),
    ("/api/realworld/world?center=-83.743,42.281&radius=999", 400),
    ("/api/realworld/world?center=0,0&radius=250", 404),
]


def positions(coordinates):
    if coordinates and isinstance(coordinates[0], list):
        for part in coordinates:
            yield from positions(part)
    else:
        yield coordinates


def quality(payload):
    features = payload.get("features")
    if features is None:
        return {}
    identifiers = [feature["properties"].get("id") for feature in features]
    valid_ids = [identifier for identifier in identifiers if identifier is not None]
    invalid = 0
    for feature in features:
        for point in positions(feature["geometry"]["coordinates"]):
            if not (len(point) >= 2 and all(math.isfinite(x) for x in point[:2])
                    and abs(point[0]) <= 180 and abs(point[1]) <= 90):
                invalid += 1
    return {
        "features": len(features),
        "missingIds": len(features) - len(valid_ids),
        "duplicateIds": len(valid_ids) - len(set(valid_ids)),
        "invalidPositions": invalid,
    }


def measure(origin, path, expected):
    start = time.perf_counter()
    try:
        response = urllib.request.urlopen(origin.rstrip("/") + path, timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        data = response.read()
        elapsed = (time.perf_counter() - start) * 1000
        if expected != response.status:
            raise ValueError(f"Unexpected HTTP {response.status} for {path}")
    return round(elapsed, 2), json.loads(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before")
    parser.add_argument("after")
    args = parser.parse_args()
    origins = [("before", args.before), ("after", args.after)]
    evidence = []
    for path, expected in CASES:
        entry = {"path": path, "status": expected}
        for run in range(6):
            for version, origin in origins[::1 if run % 2 == 0 else -1]:
                elapsed, payload = measure(origin, path, expected)
                if run == 0:
                    entry[version] = {"samplesMs": [], **quality(payload)}
                else:
                    entry[version]["samplesMs"].append(elapsed)
        for version, _ in origins:
            entry[version]["medianMs"] = statistics.median(entry[version]["samplesMs"])
        evidence.append(entry)
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()

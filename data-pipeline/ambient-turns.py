"""Bake unconditional via-node motor vehicle turn relations for the Ann Arbor pilot."""
import json
from argparse import ArgumentParser
from pathlib import Path

import requests

ENDPOINT = "https://overpass-api.de/api/interpreter"
QUERY = '[out:json][timeout:35];rel["type"="restriction"](42.238,-83.797,42.321,-83.687)->.r;(.r;node(r.r:"via"););out body;'


def extract(data):
    nodes = {n["id"]: [n["lon"], n["lat"]]
             for n in data["elements"] if n["type"] == "node"}
    ways = {}
    for item in data["elements"]:
        if item["type"] != "relation":
            continue
        tags = item["tags"]
        value = tags.get("restriction", "")
        if not value.startswith(("no_", "only_")) or any("conditional" in tag for tag in tags):
            continue
        members = {}
        for member in item["members"]:
            members.setdefault((member["role"], member["type"]), []).append(member["ref"])
        via = members.get(("via", "node"), [])
        if len(via) != 1 or via[0] not in nodes or ("via", "way") in members:
            continue
        for start in members.get(("from", "way"), []):
            for end in members.get(("to", "way"), []):
                ways.setdefault(f"osm/way/{start}", []).append(
                    [*nodes[via[0]], f"osm/way/{end}", value, tags.get("except", ""), item["id"]])
    if not ways:
        raise ValueError("No usable restriction relations in the response")
    return {"snapshot": data["osm3s"]["timestamp_osm_base"], "ways": ways}


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    if args.source:
        data = json.loads(args.source.read_text())
    else:
        response = requests.get(ENDPOINT, params={"data": QUERY}, timeout=55)
        response.raise_for_status()
        data = response.json()
    args.output.write_text(json.dumps(extract(data), separators=(",", ":"), sort_keys=True) + "\n")

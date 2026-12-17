"""Build directed lane paths and junction connections with simple OSM via-node restrictions."""

import json
from collections import defaultdict
from math import hypot
from geography import DATA
from lane_width import section, right_offset


def restrictions_at_node(relations):
    rules = defaultdict(list)
    unsupported = []
    for r in relations:
        members = {m.get("role"): m for m in r["members"]}
        via = members.get("via", {})
        start = members.get("from", {})
        end = members.get("to", {})
        rule = r["tags"].get("restriction", "")
        if (
            via.get("type") == "node"
            and start.get("type") == end.get("type") == "way"
            and rule.startswith(("only_", "no_"))
            and not r["tags"].get("except")
        ):
            rules[(via["ref"], "way/" + start["ref"])].append(
                (rule, "way/" + end["ref"])
            )
        else:
            unsupported.append(r["id"])
    return rules, unsupported


def prepare():
    source = json.loads((DATA / "network.json").read_text())
    inventory = json.loads((DATA / "inventory.json").read_text())
    tags = {f["id"]: f["tags"] for f in inventory["features"] if f["kind"] == "road"}
    rules, unsupported = restrictions_at_node(source["restrictions"])
    lanes = []
    starts = defaultdict(list)
    by_edge = defaultdict(list)
    for eid, e in enumerate(source["edges"]):
        if e["mode"] != "motor":
            continue
        t = tags.get(e["source"], {})
        total, forward, backward, width, _ = section(t)
        for enabled, begin, end, number in [
            (e["forward"], e["a"], e["b"], forward),
            (e["reverse"], e["b"], e["a"], backward),
        ]:
            if not enabled:
                continue
            a, b = source["nodes"][begin], source["nodes"][end]
            ux, uy = (
                (b[0] - a[0]) / max(0.001, hypot(b[0] - a[0], b[1] - a[1])),
                (b[1] - a[1]) / max(0.001, hypot(b[0] - a[0], b[1] - a[1])),
            )
            for i in range(number):
                offset = right_offset(width, total, number, i)
                line = [
                    [round(x + uy * offset, 3), round(y - ux * offset, 3)]
                    for x, y in (a, b)
                ]
                lane = dict(
                    edge=eid,
                    source=e["source"],
                    entry=begin,
                    exit=end,
                    ordinal=i,
                    line=line,
                    successors=[],
                )
                starts[begin].append(len(lanes))
                by_edge[eid].append(len(lanes))
                lanes.append(lane)
    for lane in lanes:
        candidates = starts[lane["exit"]]
        for i in candidates:
            to = lanes[i]
            if to["exit"] == lane["entry"]:
                continue
            if any(
                (r.startswith("only_") and target != to["source"])
                or (r.startswith("no_") and target == to["source"])
                for r, target in rules[(lane["exit"], lane["source"])]
            ):
                continue
            # Connect adjacent lane counts at changes in road width.
            if to["source"] == lane["source"] and to["ordinal"] != min(
                lane["ordinal"],
                max(
                    lanes[j]["ordinal"]
                    for j in by_edge[to["edge"]]
                    if lanes[j]["entry"] == to["entry"]
                ),
            ):
                continue
            lane["successors"].append(i)
    dest = DATA / "navigation"
    dest.mkdir(exist_ok=True)
    for k, edges in source["chunks"].items():
        ids = {i for eid in edges for i in by_edge[eid]}
        walkers = [eid for eid in edges if source["edges"][eid]["mode"] == "walk"]
        nodes = {
            n
            for eid in walkers
            for n in (source["edges"][eid]["a"], source["edges"][eid]["b"])
        }
        payload = dict(
            lanes={i: lanes[i] for i in sorted(ids)},
            walk={eid: source["edges"][eid] for eid in walkers},
            walk_nodes={n: source["nodes"][n] for n in sorted(nodes)},
        )
        (dest / (k + ".json")).write_text(json.dumps(payload, separators=(",", ":")))
    (DATA / "lanes.json").write_text(
        json.dumps(
            dict(lanes=lanes, unsupported_restrictions=unsupported),
            separators=(",", ":"),
        )
    )
    print(
        len(lanes),
        "directed lanes",
        sum(len(l["successors"]) for l in lanes),
        "connections",
    )


if __name__ == "__main__":
    prepare()

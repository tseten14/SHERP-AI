"""Export the account animation's street paths from the packaged Ann Arbor inventory."""

import heapq
import json
import math
import sqlite3
from collections import defaultdict
from itertools import groupby
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
CENTER = (-83.743, 42.282)
SIZE = 1000
SPAN = 2450
NORTH = 111_320
EAST = NORTH * math.cos(math.radians(CENTER[1]))
ARTERIALS = {"trunk", "primary", "secondary", "tertiary"}
ROUTE_STREETS = {"East Liberty Street", "South State Street"}


def project(coordinates):
    lon, lat = coordinates[:2]
    return (
        round(SIZE / 2 + (lon - CENTER[0]) * EAST * SIZE / SPAN),
        round(SIZE / 2 - (lat - CENTER[1]) * NORTH * SIZE / SPAN),
    )


def find_route(graph):
    start = min(graph, key=lambda point: math.dist(point, project((-83.7487, 42.2796))))
    finish = min(graph, key=lambda point: math.dist(point, project((-83.7386, 42.2824))))
    heap = [(0, start)]
    distances = {start: 0}
    previous = {}
    while heap:
        distance, point = heapq.heappop(heap)
        if point == finish:
            break
        if distance > distances[point]:
            continue
        for neighbor in sorted(graph[point]):
            cost = distance + math.dist(point, neighbor)
            if cost < distances.get(neighbor, math.inf):
                distances[neighbor] = cost
                previous[neighbor] = point
                heapq.heappush(heap, (cost, neighbor))
    route = [finish]
    while route[-1] in previous:
        route.append(previous[route[-1]])
    if route[-1] != start or len(route) < 3:
        raise ValueError("The featured route must follow connected streets in the inventory.")
    return route[::-1]


def main():
    dx = SPAN / (2 * EAST)
    dy = SPAN / (2 * NORTH)
    bounds = (CENTER[0] - dx, CENTER[0] + dx, CENTER[1] - dy, CENTER[1] + dy)
    roads = []
    avenues = []
    tree_cells = {}
    network = defaultdict(set)
    with sqlite3.connect(f"file:{WEB}/map-data/ann-arbor.mbtiles?mode=ro", uri=True) as db:
        lines = db.execute(
            """
            SELECT o.name, o.subclass, o.feature
            FROM object_bounds b JOIN objects o ON o.rowid = b.id
            WHERE b.maxx >= ? AND b.minx <= ? AND b.maxy >= ? AND b.miny <= ?
              AND o.class = 'ground'
            ORDER BY o.id
            """,
            bounds,
        )
        for name, subclass, raw in lines:
            geometry = json.loads(raw)["geometry"]
            if geometry["type"] != "LineString":
                continue
            points = [point for point, _ in groupby(project(raw) for raw in geometry["coordinates"])]
            if len(points) < 2:
                continue
            line = [value for point in points for value in point]
            (avenues if subclass in ARTERIALS else roads).append(line)
            if name in ROUTE_STREETS:
                for start, end in zip(points, points[1:]):
                    network[start].add(end)
                    network[end].add(start)
        trees = db.execute(
            """
            SELECT feature FROM objects
            WHERE class = 'greenery' AND subclass = 'tree'
              AND json_extract(feature, '$.geometry.coordinates[0]') BETWEEN ? AND ?
              AND json_extract(feature, '$.geometry.coordinates[1]') BETWEEN ? AND ?
            ORDER BY id
            """,
            bounds,
        )
        for (raw,) in trees:
            geometry = json.loads(raw)["geometry"]
            if geometry["type"] == "Point":
                x, y = project(geometry["coordinates"])
                tree_cells.setdefault((x // 10, y // 10), (x, y))
    data = {
        "size": SIZE,
        "roads": roads,
        "avenues": avenues,
        "trees": [value for tree in tree_cells.values() for value in tree],
        "route": find_route(network),
    }
    output = WEB / "src/components/account/account-map-data.json"
    output.write_text(json.dumps(data, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()

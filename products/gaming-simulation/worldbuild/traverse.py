"""Build a continuous Main-to-campus QA drive along connected directed map edges."""

import json
import math
import networkx as nx
import numpy as np
from geography import DATA, Terrain


def route():
    network = json.loads((DATA / "network.json").read_text())
    views = json.loads((DATA / "views.json").read_text())
    graph = nx.DiGraph()
    for e in network["edges"]:
        if e["mode"] != "motor":
            continue
        for permitted, a, b in [
            (e["forward"], e["a"], e["b"]),
            (e["reverse"], e["b"], e["a"]),
        ]:
            if permitted:
                graph.add_edge(a, b, weight=e["length_m"])

    def nearest(view):
        x, _, z = view["position"]
        return min(graph, key=lambda n: math.dist((x, -z), network["nodes"][n]))

    nodes = nx.shortest_path(
        graph, nearest(views[0]), nearest(views[3]), weight="weight"
    )
    terrain = Terrain()
    coordinates = np.array([network["nodes"][n] for n in nodes])
    height = terrain(coordinates[:, 0], coordinates[:, 1]) - 240 + 2.6
    points = [[float(x), float(h), float(-y)] for (x, y), h in zip(coordinates, height)]
    (DATA / "route.json").write_text(json.dumps(points))
    print(
        len(nodes),
        "directed graph nodes",
        sum(math.dist(a, b) for a, b in zip(points, points[1:])),
        "metres",
    )


if __name__ == "__main__":
    route()

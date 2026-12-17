"""Author and export the city's reusable Material Maker PBR graphs before baking."""

import json
import subprocess
from pathlib import Path
from geography import DATA

RECIPES = {
    "asphalt": ("voronoi", 95, (0.12, 0.12, 0.13), 0.92),
    "wet_asphalt": ("voronoi", 64, (0.08, 0.08, 0.09), 0.24),
    "road_paint": ("voronoi", 118, (0.85, 0.83, 0.73), 0.69),
    "concrete": ("voronoi", 110, (0.65, 0.62, 0.56), 0.86),
    "brick": ("bricks", 14, (0.53, 0.27, 0.18), 0.91),
    "stone": ("voronoi", 18, (0.55, 0.51, 0.45), 0.82),
    "facade": ("bricks", 6, (0.7, 0.66, 0.57), 0.83),
}


def export():
    folder = DATA / "materials"
    folder.mkdir(exist_ok=True)
    template = Path(__file__).resolve().parents[1] / "materials/asphalt.ptex"
    program = (
        DATA.parent / "tools/optional/Material Maker.app/Contents/MacOS/Material Maker"
    )
    for name, (pattern, scale, color, roughness) in RECIPES.items():
        graph = json.loads(template.read_text())
        graph.update(name=name, label=name.replace("_", " ").title())
        grain, ramp, output = graph["nodes"]
        grain.update(type=pattern, seed_int=251)
        grain["parameters"] = (
            {"rows": scale, "columns": max(2, scale // 3), "mortar": 0.035}
            if pattern == "bricks"
            else {"scale_x": scale, "scale_y": scale}
        )
        port = int(pattern == "voronoi")
        for point, multiplier in zip(
            ramp["parameters"]["gradient"]["points"], [0.68, 0.96, 1.06]
        ):
            point.update(zip("rgb", (min(1, c * multiplier) for c in color)))
        output["parameters"].update(size=8, roughness=roughness)
        graph["connections"][0]["from_port"] = port
        graph["nodes"].append(
            dict(
                name="Relief",
                type="normal_map",
                node_position={"x": 250, "y": 180},
                parameters={},
            )
        )
        for source, source_port, target, target_port in [
            ("aggregate", port, "Relief", 0),
            ("Relief", 0, "Material", 4),
            ("bitumen", 0, "Material", 5),
            ("aggregate", port, "Material", 6),
        ]:
            graph["connections"].append(
                {
                    "from": source,
                    "from_port": source_port,
                    "to": target,
                    "to_port": target_port,
                }
            )
        path = folder / (name + ".ptex")
        path.write_text(json.dumps(graph, indent=2))
        subprocess.run(
            [
                str(program),
                "--export-material",
                "--target",
                "Blender",
                "-o",
                str(folder),
                str(path),
            ],
            check=True,
        )
        if not (folder / (name + "_albedo.png")).exists():
            raise RuntimeError(name)


if __name__ == "__main__":
    export()

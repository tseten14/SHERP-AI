"""Use the loopback MCP bridge to assemble new, versioned source scenes."""

import asyncio
import json
import os
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def run():
    data = (
        Path(
            os.environ.get(
                "SHERPAI_GAME_DATA",
                Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
            )
        )
        / "ann-arbor"
    )
    out = data / "art"
    out.mkdir(exist_ok=True)
    server = StdioServerParameters(
        command="uvx",
        args=["mcp-for-blender"],
        env={**os.environ, "DISABLE_TELEMETRY": "true"},
    )
    async with stdio_client(server) as streams, ClientSession(*streams) as session:
        await session.initialize()
        scene = await session.call_tool("get_scene_info", {})
        if "AnnArborProduction" not in str(scene.content):
            raise RuntimeError(str(scene.content))
        clear = await session.call_tool(
            "execute_blender_code",
            {
                "code": "import bpy\nassert bpy.context.scene.name == 'AnnArborProduction' and not bpy.data.filepath\nassert set(o.name for o in bpy.context.scene.objects) <= {'Camera','Cube','Light'}\nfor o in list(bpy.context.scene.objects): bpy.data.objects.remove(o,do_unlink=True)\nprint('READY')"
            },
        )
        if "READY" not in str(clear.content):
            raise RuntimeError(str(clear.content))
        catalog = json.loads((data / "world.json").read_text())["chunks"]
        keys = sorted(catalog, key=lambda k: sum(int(a) ** 2 for a in k.split("_")))
        for version, subset in enumerate([keys[:1], keys[1:9], keys[9:]], 1):
            path = out / f"ann_arbor_world_v{version:03}.blend"
            if path.exists():
                raise FileExistsError(path)
            for offset in range(0, len(subset), 6):
                tasks = [
                    (str(data / "chunks" / catalog[k]["file"]), catalog[k]["origin"])
                    for k in subset[offset : offset + 6]
                ]
                code = f"""import bpy
assert bpy.context.scene.name == 'AnnArborProduction'
for path, origin in {tasks!r}:
    bpy.ops.import_scene.gltf(filepath=path)
    for obj in bpy.context.selected_objects:
        if obj.parent is None:
            obj.location.x += origin[0]
            obj.location.y += origin[1]
print("IMPORT_OK")
"""
                r = await session.call_tool("execute_blender_code", {"code": code})
                if "IMPORT_OK" not in str(r.content):
                    raise RuntimeError(str(r.content))
            r = await session.call_tool(
                "execute_blender_code",
                {
                    "code": f"import bpy\nbpy.ops.wm.save_as_mainfile(filepath={str(path)!r},compress=True)\nprint('SAVE_OK')"
                },
            )
            if not path.exists():
                raise RuntimeError(str(r.content))
            print(path, flush=True)


if __name__ == "__main__":
    asyncio.run(run())

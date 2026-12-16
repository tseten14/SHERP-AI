"""Refine the licensed sedan in a dedicated, empty Blender MCP session."""

import asyncio
import os
from pathlib import Path
import tempfile
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

AUTHOR = """
import bpy
from pathlib import Path
assert bpy.context.scene.name == 'SherpAIFreeRoamVehicle' and not bpy.data.filepath
assert set(bpy.context.scene.objects.keys()) <= {'Cube','Camera','Light'}
for o in list(bpy.context.scene.objects): bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.import_scene.gltf(filepath=str(source))
wheels = [o for o in bpy.context.scene.objects if o.name.startswith('wheel_')]
assert len(wheels)==4
for mat in bpy.data.materials:
    if not mat.node_tree: continue
    bsdf = next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None)
    if bsdf and mat.name.startswith('paint'):
        bsdf.inputs['Coat Weight'].default_value=.62
        bsdf.inputs['Coat Roughness'].default_value=.17
    if bsdf and mat.name.startswith('light_'):
        bsdf.inputs['Coat Weight'].default_value=.45
for o in wheels:
    o['sherpai_role']='steerable wheel' if '_F' in o.name else 'rear wheel'
bpy.ops.wm.save_as_mainfile(filepath=str(target/'flagship.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(target/'flagship.glb'),export_extras=True,export_yup=True)
print('FLAGSHIP_READY')
"""


async def main():
    import json

    data = (
        Path(
            os.environ.get(
                "SHERPAI_GAME_DATA",
                Path.home() / "Library/Application Support/SherpAI/Gaming Simulation",
            )
        )
        / "ann-arbor"
    )
    source = (
        data
        / json.loads((data / "free-roam.json").read_text())["directory"]
        / "sedan-detail.glb"
    )
    target = Path(tempfile.mkdtemp(dir=data / "art", prefix="flagship-"))
    params = StdioServerParameters(
        command="uvx",
        args=["--offline", "mcp-for-blender"],
        env={**os.environ, "DISABLE_TELEMETRY": "true"},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as session:
        await session.initialize()
        info = await session.call_tool("get_scene_info", {})
        if "SherpAIFreeRoamVehicle" not in str(info.content):
            raise RuntimeError("Dedicated vehicle authoring scene required")
        code = (
            f"from pathlib import Path\nsource=Path({str(source)!r})\ntarget=Path({str(target)!r})\n"
            + AUTHOR
        )
        result = await session.call_tool("execute_blender_code", {"code": code})
        if (
            "FLAGSHIP_READY" not in str(result.content)
            or not (target / "flagship.glb").is_file()
        ):
            raise RuntimeError(str(result.content))
        pointer = target / "source.tmp"
        pointer.write_text(
            json.dumps({"asset": str((target / "flagship.glb").relative_to(data))})
        )
        pointer.replace(data / "art/flagship.json")
        print(target)
        await session.call_tool(
            "execute_blender_code",
            {
                "code": "import bpy\nassert bpy.context.scene.name=='SherpAIFreeRoamVehicle'\nbpy.app.timers.register(lambda: bpy.ops.wm.quit_blender() and None,first_interval=1.)"
            },
        )


if __name__ == "__main__":
    asyncio.run(main())

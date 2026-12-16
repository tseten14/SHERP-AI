"""Run with uv run --with mcp python scripts/blender_smoke.py in the product directory."""
import asyncio
import json
import os
import tempfile
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    root = Path("generated").resolve()
    root.mkdir(exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix="blender-", dir=root))
    launch = StdioServerParameters(command="uvx", args=["mcp-for-blender"],
                                  env={**os.environ, "DISABLE_TELEMETRY": "true"})
    async with stdio_client(launch) as streams, ClientSession(*streams) as session:
        await session.initialize()
        info = await session.call_tool("get_scene_info", {})
        if "GamingFoundationFixture" not in str(info.content):
            raise RuntimeError("Start the dedicated GamingFoundationFixture Blender instance")
        script = """
import bpy
from pathlib import Path
scene = bpy.context.scene
assert scene.name == 'GamingFoundationFixture' and not bpy.data.filepath
bpy.ops.mesh.primitive_uv_sphere_add(location=(0,0,1.6))
prop = bpy.context.object
prop.name = 'BenchmarkBeacon'
material = bpy.data.materials.new('Amber')
material.diffuse_color = (0.9,0.24,0.03,1)
prop.data.materials.append(material)
scene.camera = scene.objects['Camera']
scene.objects['Light'].data.energy = 1600
scene.render.resolution_x = 480
scene.render.resolution_y = 320
scene.render.resolution_percentage = 100
scene.render.engine = 'CYCLES'
scene.cycles.samples = 2
scene.render.filepath = str(output / 'preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(output / 'beacon-v1.blend'))
bpy.ops.export_scene.gltf(filepath=str(output / 'beacon.glb'), use_selection=True)
count = len(scene.objects)
bpy.ops.import_scene.gltf(filepath=str(output / 'beacon.glb'))
assert len(scene.objects) == count + 1
assert len(bpy.context.selected_objects[0].data.vertices) == len(prop.data.vertices) or len(bpy.context.selected_objects[0].data.polygons) >= len(prop.data.polygons)
bpy.ops.render.render(write_still=True)
print('ROUNDTRIP_OK')
"""
        code = "from pathlib import Path\noutput = Path(" + repr(str(output)) + ")\n" + script
        result = await session.call_tool("execute_blender_code", {"code":code})
        if "ROUNDTRIP_OK" not in str(result.content) or not (output/"preview.png").is_file():
            raise RuntimeError(str(result.content))
        print(json.dumps({f.name:f.stat().st_size for f in output.iterdir()}))

if __name__ == "__main__":
    asyncio.run(main())

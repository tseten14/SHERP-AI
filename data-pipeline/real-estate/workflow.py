"""Optional adapter for operator-reviewed local ComfyUI image-to-video graphs."""
import asyncio
import json
import os
from pathlib import Path
import signal
import tempfile
from uuid import uuid4

import cv2
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def graph(template, values):
    """Replace literal slots, never execute submitted graph text or Python."""
    used = set()

    def fill(value):
        if isinstance(value, list):
            return [fill(item) for item in value]
        if isinstance(value, dict):
            return {key: fill(item) for key, item in value.items()}
        if isinstance(value, str) and value in values:
            used.add(value)
            return values[value]
        return value

    result = fill(template)
    if used != values.keys():
        raise ValueError("Incomplete local workflow")
    return result


def server():
    binary = Path(os.environ["ESTATE_COMFY_MCP"])
    return StdioServerParameters(command=str(binary), env={
        "COMFY_BIN": str(binary.with_name("comfy")), "COMFYUI_URL": "http://127.0.0.1:8188",
        "PATH": os.environ["PATH"], "HOME": os.environ["HOME"],
    })


async def execute(workflow, folder, progress):
    stopped = asyncio.Event()
    loop = asyncio.get_running_loop()
    loop.add_signal_handler(signal.SIGTERM, stopped.set)
    async with stdio_client(server()) as streams, ClientSession(*streams) as session:
        await session.initialize()

        async def call(name, **args):
            response = await session.call_tool(name, args)
            if response.is_error:
                raise RuntimeError(name)
            return response.structured_content or json.loads(response.content[0].text)

        if stopped.is_set():
            raise InterruptedError()
        run = await call("run_workflow", workflow_path=str(workflow), wait=False, confirm_spend=False)
        prompt_id = run["prompt_id"]
        progress(25)
        complete = False
        try:
            while not stopped.is_set():
                status = await call("job", action="wait", prompt_id=prompt_id, timeout_seconds=2)
                if not status.get("timed_out"):
                    complete = True
                    break
            if stopped.is_set():
                raise InterruptedError()
            progress(75)
            await call("fetch_outputs", prompt_id=prompt_id, out_dir=str(folder))
        finally:
            if not complete:
                await call("job", action="cancel", prompt_id=prompt_id)


def generate(image, spec, prompt, count, fps, progress):
    name = spec["model"]
    if name not in ("ltx23", "ltx25", "hunyuan") or name not in os.environ.get("ESTATE_APPROVED_MODELS", "").split(","):
        raise ValueError("Model not approved")
    path = Path(os.environ["ESTATE_WORKFLOWS"]) / (name+".json")
    source = Path(os.environ["ESTATE_COMFY_INPUT"]) / ("estate-"+uuid4().hex+".png")
    data = graph(json.loads(path.read_text()), {
        "$photo": source.name, "$prompt": prompt, "$frames": count+1, "$fps": fps,
        "$width": image.width, "$height": image.height,
    })
    with tempfile.TemporaryDirectory() as folder:
        workflow = Path(folder) / "graph.json"
        workflow.write_text(json.dumps(data))
        try:
            image.save(source)
            asyncio.run(execute(workflow, folder, progress))
        finally:
            source.unlink(missing_ok=True)
        video, = Path(folder).rglob("*.mp4")
        capture = cv2.VideoCapture(str(video))
        try:
            for _ in range(count):
                ok, frame = capture.read()
                if not ok or frame.shape[:2] != (image.height, image.width):
                    raise ValueError("Unexpected workflow output")
                yield cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        finally:
            capture.release()

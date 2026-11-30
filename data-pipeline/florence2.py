"""Offline Florence-2-base-ft observations.

The remote model code is pinned to revision f6c1a25888ffc1d945ee8a1a77ac833c7303d46e.
Run it with data-pipeline/.venv-florence2, which has Transformers 4.46.3.
Transformers 5 cannot construct this checkpoint's configuration.

    data-pipeline/.venv-florence2/bin/python data-pipeline/florence2.py photo.jpg out.json

Descriptions are model output, not verified facts. This script is not called
by the driving loop.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import torch
from PIL import Image
from transformers import AutoModelForCausalLM, AutoProcessor

REPO = "microsoft/Florence-2-base-ft"
REVISION = "f6c1a25888ffc1d945ee8a1a77ac833c7303d46e"
TASKS = ("<CAPTION>", "<OD>", "<OCR>")


def run(image_path: Path) -> dict:
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    image = Image.open(image_path).convert("RGB")
    processor = AutoProcessor.from_pretrained(
        REPO, revision=REVISION, trust_remote_code=True
    )
    model = AutoModelForCausalLM.from_pretrained(
        REPO,
        revision=REVISION,
        trust_remote_code=True,
        torch_dtype=torch.float32,
        attn_implementation="eager",
    ).to(device)
    model.eval()
    observations = []
    for task in TASKS:
        inputs = processor(text=task, images=image, return_tensors="pt")
        inputs = {
            key: value.to(device) if hasattr(value, "to") else value
            for key, value in inputs.items()
        }
        if device == "mps":
            torch.mps.synchronize()
        started = time.perf_counter()
        with torch.inference_mode():
            generated = model.generate(
                input_ids=inputs["input_ids"],
                pixel_values=inputs["pixel_values"],
                max_new_tokens=256,
                num_beams=1,
                do_sample=False,
            )
        if device == "mps":
            torch.mps.synchronize()
        text = processor.batch_decode(generated, skip_special_tokens=False)[0]
        parsed = processor.post_process_generation(
            text, task=task, image_size=image.size
        )
        observations.append(
            {
                "task": task,
                "seconds": round(time.perf_counter() - started, 2),
                "parsed": parsed,
            }
        )
    allocated = (
        torch.mps.current_allocated_memory() if device == "mps" else None
    )
    return {
        "model": REPO,
        "revision": REVISION,
        "license": "mit",
        "device": device,
        "verified": False,
        "image": {"width": image.size[0], "height": image.size[1]},
        "mps_allocated_bytes": allocated,
        "observations": observations,
    }


def main() -> None:
    source = Path(sys.argv[1])
    destination = Path(sys.argv[2])
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(run(source), indent=2) + "\n")
    print(destination)


if __name__ == "__main__":
    main()

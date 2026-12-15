"""One offline job per process. The parent owns authentication, queue and cache."""
import gc
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import time

import cv2
import numpy as np
from PIL import Image, ImageOps

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
Image.MAX_IMAGE_PIXELS = 32_000_000
cv2.setNumThreads(2)


def progress(percent):
    print("progress", int(percent), flush=True)


def prepare(source, size):
    with Image.open(source) as image:
        if image.width * image.height > Image.MAX_IMAGE_PIXELS:
            raise ValueError("Image too large")
        return ImageOps.fit(ImageOps.exif_transpose(image).convert("RGB"), size,
                            method=Image.Resampling.LANCZOS)


def estimate(image, quality, target):
    import torch
    api = runpy.run_path(str(Path(__file__).resolve().parents[1] / "depth-anything3.py"))
    model, device = api["load_model"](api["BASE_MODEL"], api["pick_device"]())
    progress(23)
    start = time.monotonic()
    result = model.inference([image], process_res=504 if quality == "fine" else 336)
    depth = np.asarray(result.depth[0], dtype=np.float32)
    if not np.isfinite(depth).all() or depth.min() <= 0:
        raise ValueError("Invalid predicted depth")
    elapsed = time.monotonic()-start
    confidence = np.asarray(result.conf[0], dtype=np.float32)
    points, _ = api["camera_points"](depth, result.intrinsics[0], confidence,
                                    api["adaptive_minimum"](confidence))
    # Relative camera space only. Uniform subsampling caps download and cache size.
    api["write_ply"](target/"estimated.ply", points[::max(1, (len(points)+39999)//40000)])
    print(json.dumps(dict(device=device, inference=elapsed,
                          driverBytes=torch.mps.driver_allocated_memory() if device == "mps" else None)))
    return cv2.resize(depth, image.size, interpolation=cv2.INTER_LINEAR)


def relight(rgb, look):
    # Deliberately deterministic photographic grades. Never inpaint architecture.
    gains = {"gold": (1.14, 1.01, .81), "night": (.37, .49, .72),
             "warm": (1.09, 1.02, .93), "winter": (.91, .98, 1.1)}
    if look == "original":
        return rgb
    return np.clip(rgb.astype(np.float32)*gains[look], 0, 255).astype(np.uint8)


def parallax(image, depth, motion, look, count):
    """Back-project relative depth, translate the eye and solve inverse projection.

    The camera path is small and overscanned. Clamp disparity and smooth its
    edges to avoid large disocclusions in a single view. No invented surfaces.
    """
    source = relight(np.array(image), look)
    h, w = depth.shape
    inv = 1 / depth
    lo, hi = np.percentile(inv, [3, 97])
    disparity = np.clip((inv-lo) / max(hi-lo, 1e-6), 0, 1).astype(np.float32)
    disparity = cv2.GaussianBlur(disparity, (0, 0), max(1.5, w/200))
    y, x = np.indices((h, w), dtype=np.float32)
    x -= (w-1)/2
    y -= (h-1)/2
    for i in range(count):
        u = i / (count-1)
        t = u*u*(3-2*u)
        dx, dy, dz = {"push": (0, 0, .055*t), "slide": (.028*(2*t-1), 0, 0),
                      "rise": (0, -.032*t, 0), "reveal": (0, -.02*t, -.025*t)}[motion]
        # For a pinhole camera, source x = target x * (1 - Tz/Z) + f*Tx/Z.
        near = disparity
        for _ in range(2):
            scale = .93*(1-dz*near)
            sx = x*scale + (w-1)/2 + w*dx*near
            sy = y*scale + (h-1)/2 + h*dy*near
            near = cv2.remap(disparity, sx, sy, cv2.INTER_LINEAR)
        yield cv2.remap(source, sx, sy, cv2.INTER_LINEAR)


def prompt(spec):
    camera = {"push": "slow dolly forward", "slide": "smooth lateral track right",
              "rise": "gradual vertical crane up", "reveal": "wide rising drone pullback"}
    look = {"original": "existing lighting", "night": "night blue hour",
            "gold": "golden hour sunlight", "warm": "soft warm interior lighting",
            "winter": "winter sunlight", "stage": "minimal staged furniture",
            "sofa": "place one compact sofa against a clear wall",
            "renovate": "freshly painted walls and refinished flooring"}
    return (f"Architectural film, {camera[spec['motion']]}, {look[spec['look']]}. "
            "Static scene. Preserve the photograph's floor plan, exact walls, doors, "
            "windows, masonry and straight verticals. No people or text.")


def wan(image, spec, count, weights):
    import torch
    from diffusers import WanImageToVideoPipeline, WanTransformer3DModel
    device = "mps" if torch.backends.mps.is_available() else "cuda"
    # UMT5 and the video transformer must never be resident together.
    dtype = torch.bfloat16
    pipe = WanImageToVideoPipeline.from_pretrained(
        weights, transformer=None, image_encoder=None, image_processor=None,
        local_files_only=True, dtype=dtype, expand_timesteps=True)
    if device == "mps":
        # Leave headroom for the browser and avoid a second copy of UMT5 in Metal.
        torch.set_num_threads(4)
        torch.mps.set_per_process_memory_fraction(.28)
    else:
        pipe.text_encoder.to(device)
    progress(16)
    with torch.inference_mode():
        embeds, negative = pipe.encode_prompt(
            prompt(spec), "warped walls, motion blur, extra windows, flicker, distorted lines",
            device=device, max_sequence_length=128)
    pipe.text_encoder = None
    gc.collect()
    if device == "mps":
        torch.mps.empty_cache()
    progress(25)
    if device == "mps":
        # The official FP32 shards are ~20 GB. Map them read-only and let
        # Accelerate cast and upload individual layers as they execute.
        from accelerate import cpu_offload, init_empty_weights
        from safetensors.torch import load_file
        folder = Path(weights) / "transformer"
        config = WanTransformer3DModel.load_config(folder, local_files_only=True)
        with init_empty_weights():
            transformer = WanTransformer3DModel.from_config(config)
        # Respect Diffusers' precision exclusions when constructing meta parameters.
        for name, param in transformer.named_parameters():
            if not any(part in name for part in transformer._keep_in_fp32_modules):
                param.data = param.data.to(dtype=dtype)
        state = {}
        for shard in sorted(folder.glob("diffusion_pytorch_model-*.safetensors")):
            state.update(load_file(shard, device="cpu"))
        if state.keys() != transformer.state_dict().keys():
            raise ValueError("Incompatible local Wan checkpoint")
        transformer.rope.to(device)
        pipe.transformer = cpu_offload(transformer.eval(), torch.device(device), state_dict=state)
    else:
        pipe.transformer = WanTransformer3DModel.from_pretrained(
            weights, subfolder="transformer", local_files_only=True, dtype=dtype).to(device)
    pipe.vae.to(device=device, dtype=torch.float32)
    pipe.vae.enable_tiling()
    steps = 24 if spec["quality"] == "fine" else 12

    def report(pipeline, i, timestep, kwargs):
        if device == "mps" and i + 1 == steps:
            # Temporal decode needs more working memory than denoising.
            # Diffusers places latents on the VAE device after this callback.
            pipeline.vae.to("cpu")
            torch.mps.empty_cache()
        progress(30+54*(i+1)/steps)
        return kwargs

    frames = pipe(image=image, prompt_embeds=embeds, negative_prompt_embeds=negative,
                  height=image.height, width=image.width, num_frames=count+1,
                  num_inference_steps=steps, guidance_scale=4.5,
                  generator=torch.Generator(device="cpu").manual_seed(42),
                  callback_on_step_end=report, output_type="np").frames[0]
    if not np.isfinite(frames).all() or frames.std() < .01:
        raise ValueError("Invalid video")
    if device == "mps":
        print("driverBytes", torch.mps.driver_allocated_memory())
    return (np.clip(f*255, 0, 255).astype(np.uint8) for f in frames[:count])


def encode(frames, size, fps, count, path, start):
    w, h = size
    from imageio_ffmpeg import get_ffmpeg_exe
    command = [get_ffmpeg_exe(), "-nostdin", "-v", "error", "-y", "-f", "rawvideo",
               "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
               "-an", "-c:v", "libx264", "-threads", "2", "-crf", "17",
               "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as proc:
        written = 0
        for frame in frames:
            # Keep disclosure visible in downloaded copies and fullscreen playback.
            frame = np.ascontiguousarray(frame)
            cv2.rectangle(frame, (0,h-22), (151,h), (15,34,50), -1)
            cv2.putText(frame, "AI concept / estimated", (6,h-7),
                        cv2.FONT_HERSHEY_SIMPLEX, .38, (255,255,255), 1, cv2.LINE_AA)
            proc.stdin.write(frame.tobytes())
            written += 1
            if written % 4 == 0:
                progress(start + (98-start)*written/count)
        proc.stdin.close()
        if proc.wait() or written != count:
            raise RuntimeError("Video encoding failed")


def render(spec, source, target):
    progress(5)
    fine = spec["quality"] == "fine"
    video = spec["model"] != "depth"
    w, h = ((576,320) if fine else (384,224)) if video else ((1280,720) if fine else (768,432))
    size = (w,h) if spec["aspect"] == "wide" else (h,w)
    image = prepare(source, size)
    fps = 12 if video else 24
    count = fps*spec["seconds"]
    if not video:
        depth = estimate(image, spec["quality"], target)
        progress(45)
        relative = cv2.normalize(1/depth, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        Image.fromarray(relative).save(target/"depth.png")
        frames = parallax(image, depth, spec["motion"], spec["look"], count)
    elif spec["model"] == "wan":
        frames = wan(image, spec, count, os.environ["ESTATE_WAN_WEIGHTS"])
    else:
        from workflow import generate
        frames = generate(image, spec, prompt(spec), count, fps, progress)
    encode(frames, size, fps, count, target/"concept.mp4", 85 if video else 48)
    progress(100)


if __name__ == "__main__":
    render(json.loads(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))

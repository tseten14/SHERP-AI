"""Offline temporal autoencoder round trip. This measures one component only."""

from pathlib import Path
import os
import time
import json
import numpy as np
from PIL import Image
import torch
from diffusers import AutoencoderKLWan

torch.set_num_threads(3)
c = Path(os.environ["CACHE"])
frames = [
    Image.open(c / f"turn19-{i}.jpg").resize((224, 128), Image.Resampling.LANCZOS)
    for i in range(680, 689)
]
sample = torch.tensor(np.stack(frames)).permute(3, 0, 1, 2).unsqueeze(0) / 127.5 - 1
start = time.perf_counter()
with torch.inference_mode():
    model = AutoencoderKLWan.from_pretrained(
        os.environ["WAN_VAE"], local_files_only=True, torch_dtype=torch.float16
    )
    ready = time.perf_counter()
    latent = model.encode(sample.half()).latent_dist.mode()
    reconstruction = model.decode(latent).sample.float().clip(-1, 1)
    finish = time.perf_counter()
    assert torch.isfinite(reconstruction).all() and sample.shape == reconstruction.shape
    psnr = float(-10 * torch.log10(torch.mean(((sample - reconstruction) / 2) ** 2)))
    metrics = dict(
        frames=len(frames),
        resolution=frames[0].size,
        load=ready - start,
        seconds=finish - ready,
        psnr=psnr,
        torch=torch.__version__,
    )
    print(metrics)
    (c / "wan-vae.json").write_text(json.dumps(metrics, indent=2) + "\n")
    compare = torch.cat([sample, reconstruction], dim=-1)[0].permute(1, 2, 3, 0)
    Image.fromarray(((compare + 1) * 127.5).byte().numpy().reshape(-1, 448, 3)).save(
        c / "wan-vae.png"
    )

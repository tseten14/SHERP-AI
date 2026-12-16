"""Run one approved, locally staged model per process and record output quality and memory."""
import argparse
import json
import os
from pathlib import Path
import resource
import threading
import time

import numpy as np
import torch
import trimesh
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument("model", choices=["map","hunyuan"])
parser.add_argument("--device",choices=["mps","cpu"],default="mps")
parser.add_argument("--steps",type=int,default=20)
parser.add_argument("--cabinet", action="store_true", help="Generate the Ann Arbor street cabinet from its original RGBA reference.")
args = parser.parse_args()
if args.cabinet and args.model != "hunyuan": parser.error("--cabinet requires the shape model")
root = Path(os.environ.get("SHERPAI_GAME_DATA",Path.home() / "Library/Application Support/SherpAI/Gaming Simulation"))
out = root / "model-tests" / args.model
if args.cabinet: out = root / "ann-arbor/props"
out.mkdir(parents=True,exist_ok=True)
inputs = sorted((out.parent/"inputs").glob("angle-*.png"))
if args.cabinet: inputs = [out / "cabinet.png"]
else: assert len(inputs) == 3
torch.manual_seed(41)
peak_driver = [0]
done = threading.Event()
def sample_driver():
    while not done.wait(.1):
        if args.device == "mps":
            peak_driver[0] = max(peak_driver[0],torch.mps.driver_allocated_memory())
threading.Thread(target=sample_driver,daemon=True).start()
start = time.monotonic()
with torch.inference_mode():
    if args.model == "map":
        from mapanything.models import MapAnything
        from mapanything.utils.image import load_images
        model = MapAnything.from_pretrained(str(root/"models/mapanything"),local_files_only=True).to(args.device).eval()
        views = load_images(list(map(str,inputs)),resize_mode="square",size=224)
        ready = time.monotonic()
        predictions = model.infer(views,memory_efficient_inference=True,minibatch_size=1,use_amp=False,apply_mask=False)
        clouds = []
        colors = []
        for index,pred in enumerate(predictions):
            points = pred["pts3d"][0].detach().float().cpu().numpy()
            h,w,_ = points.shape
            rgba = np.array(Image.open(inputs[index]).convert("RGBA").resize((w,h)))
            keep = (rgba[:,:,3]>220) & np.isfinite(points).all(axis=-1)
            clouds.append(points[keep])
            colors.append(rgba[keep,:3])
        xyz = np.concatenate(clouds)
        assert len(xyz)>500 and np.ptp(xyz,axis=0).min()>0
        trimesh.PointCloud(xyz,colors=np.concatenate(colors)).export(out/"vehicle.ply")
        cam = [p["camera_poses"][0,:3,3].detach().cpu().numpy() for p in predictions]
        quality = {"foreground_points":len(xyz),"predicted_camera_travel_m":float(np.linalg.norm(cam[2]-cam[0])),"known_camera_travel_m":float(np.linalg.norm(np.array([5,-6,3.4])-np.array([2.6,-7.4,3]))),"bounds_m":np.ptp(xyz,axis=0).tolist()}
    else:
        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
        folder = root/"models/hunyuan/hunyuan3d-dit-v2-mini"
        model = Hunyuan3DDiTFlowMatchingPipeline.from_single_file(str(folder/"model.fp16.safetensors"),str(folder/"config.yaml"),device=args.device,dtype=torch.float16 if args.device=="mps" else torch.float32,use_safetensors=True)
        ready = time.monotonic()
        mesh = model(image=Image.open(inputs[0]).convert("RGBA"),num_inference_steps=args.steps,octree_resolution=128,num_chunks=2048,generator=torch.Generator().manual_seed(41))[0]
        assert mesh is not None and len(mesh.faces)>100 and np.isfinite(mesh.vertices).all()
        mesh.export(out/("cabinet-source.glb" if args.cabinet else "vehicle.glb"))
        quality = {"vertices":len(mesh.vertices),"faces":len(mesh.faces),"watertight":bool(mesh.is_watertight),"bounds_model_units":mesh.extents.tolist(),"components":len(mesh.split(only_watertight=False))}
if args.device=="mps":
    torch.mps.synchronize()
done.set()
report = dict(model=args.model,device=args.device,load_seconds=ready-start,inference_and_export_seconds=time.monotonic()-ready,peak_rss_bytes=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,sampled_peak_mps_driver_bytes=peak_driver[0],quality=quality)
(out/(args.device+".json")).write_text(json.dumps(report,indent=2)+"\n")
print(json.dumps(report))

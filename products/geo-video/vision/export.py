"""Choose a validation winner, verify ONNX parity, and publish a local manifest."""

import hashlib
import json
import resource
import sys
import time

import numpy as np
import onnxruntime as ort
import torch
from safetensors.torch import load_file

from .data import LAB, VERSION, cache
from .network import GeoVision


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def bench(call):
    for _ in range(3):
        call()
    begin = time.perf_counter()
    for _ in range(30):
        call()
    return round((time.perf_counter() - begin) * 1000 / 30, 4)


@torch.inference_mode()
def export(name):
    if not name.isidentifier() or not (LAB / name).resolve().is_relative_to(LAB):
        raise ValueError("Invalid run name")
    folder = LAB / name
    config = json.loads((folder / "config.json").read_text())
    history = json.loads((folder / "curve.json").read_text())
    best = min(history, key=lambda row: row["score"])
    net = GeoVision(config["separate"])
    weights = folder / "best.safetensors"
    net.load_state_dict(load_file(str(weights)))
    net.eval()
    torch.set_num_threads(2)
    if config["dataset"]:
        from .records import imported
        from .train import fingerprint

        data = imported(config["dataset"], "validation")
        if (
            fingerprint([torch.from_numpy(a) for a in data])
            != config["data"]["validation"]
        ):
            raise ValueError("Validation set changed")
    else:
        data = cache("validation")
    x = torch.from_numpy(data[0][:20]).float() / 255
    example = x[:1].contiguous()
    timings = {"pytorch_cpu_ms": bench(lambda: net(example))}
    graph = folder / "model.onnx"
    torch.onnx.export(
        net,
        example,
        str(graph),
        input_names=["image"],
        output_names=["objects", "semantic", "lane", "relative", "weather"],
        opset_version=17,
        dynamo=False,
    )
    session = ort.SessionOptions()
    session.intra_op_num_threads = 2
    runtime = ort.InferenceSession(
        str(graph), session, providers=["CPUExecutionProvider"]
    )

    def infer(a):
        return runtime.run(None, {"image": a.numpy()})

    timings["onnx_ms"] = bench(lambda: infer(example))
    error = max(
        float(abs(v.numpy() - u).max())
        for a in x.split(1)
        for u, v in zip(infer(a), net(a), strict=True)
    )
    if not np.isfinite(error) or error > 0.001:
        raise ValueError("ONNX conversion drift")
    if torch.backends.mps.is_available():
        mps = example.to("mps")
        expected = net(example)
        net.to("mps")

        def call():
            result = net(mps)
            torch.mps.synchronize()
            return result

        timings["mps_ms"] = bench(call)
        timings["mps_max_delta"] = max(
            float((a.cpu() - b).abs().max())
            for a, b in zip(call(), expected, strict=True)
        )
    return {
        "run": name,
        "config": config,
        "best": best,
        "epochs": len(history),
        "seconds": sum(e["seconds"] for e in history),
        "timings": timings,
        "onnx_max_delta": error,
        "checkpoint_sha256": digest(weights),
        "checkpoint_bytes": weights.stat().st_size,
        "onnx_sha256": digest(graph),
        "onnx_bytes": graph.stat().st_size,
        "process_peak_mib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        / (1048576 if sys.platform == "darwin" else 1024),
    }


def publish(names):
    variants = [export(name) for name in names]
    # Select the smallest within 5% of best weighted validation loss.
    if any(
        v["config"]["data"] != variants[0]["config"]["data"]
        or v["config"]["weights"] != variants[0]["config"]["weights"]
        for v in variants
    ):
        raise ValueError("Compare identical data and task weights")
    ceiling = min(r["best"]["score"] for r in variants) * 1.05
    winner = min(
        (v for v in variants if v["best"]["score"] <= ceiling),
        key=lambda v: v["checkpoint_bytes"],
    )
    record = {
        "version": "GeoVision v1 experimental",
        "data": variants[0]["config"].get("generator", VERSION),
        "selected": winner["run"],
        "variants": variants,
    }
    (LAB / "release.json").write_text(json.dumps(record, indent=2))
    print(json.dumps(record))


if __name__ == "__main__":
    publish(sys.argv[1:])

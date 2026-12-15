"""Local test outputs. See BENCHMARKS.md for scope."""

import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import av
import cv2
import numpy as np
import onnxruntime as ort

from media import Encoder, frames, inspect
from models import NanoDet, Options
from scene import Road
from tracking import ImageMotion, Tracker, iou
from worker import peak_mb, run

PHOTO = "c2e7a45680db538c104e784ffaf632c05419448e3a5e74e0c34dad3e41d34636"
QUANT = "8dd32b85f2d273e9047f1d6b59e0b2fd008b1076338107bb547ac28942cdf90b"
# Manually marked at 840 x 637. One pickup and one distant passenger vehicle.
LABELS = {"truck": [394, 334, 535, 459], "car": [618, 372, 659, 407]}


def highway(photo, path):
    if hashlib.sha256(photo.read_bytes()).hexdigest() != PHOTO:
        raise ValueError("Photo checksum mismatch")
    image = cv2.resize(cv2.imread(str(photo)), (840, 638))
    enc = Encoder(path, {"width": 840, "height": 638, "fps": 10})
    labels = []
    for i in range(30):
        m = cv2.getRotationMatrix2D((420, 319), 0, 1 + i * 0.005)
        enc.write(
            cv2.warpAffine(image, m, (840, 638)), i * 9000 + (4500 if i > 10 else 0)
        )
        labels.append(
            {
                label: (np.array(box).reshape(2, 2) @ m[:, :2].T + m[:, 2]).flatten()
                for label, box in LABELS.items()
            }
        )
    enc.close()
    return labels


def road_cases(root):
    rng = np.random.default_rng(42)
    for scenario in [
        "urban",
        "night",
        "rain",
        "curve",
        "occlusion",
        "dense",
        "intersection",
        "pedestrian",
        "cyclist",
    ]:
        enc = Encoder(
            root / (scenario + ".mp4"), {"width": 512, "height": 288, "fps": 10}
        )
        for i in range(12):
            img = np.full((288, 512, 3), (233, 195, 145), np.uint8)
            for x in range(0, 512, 34):
                cv2.rectangle(img, (x, 65 + x % 57), (x + 30, 170), (122, 103, 95), -1)
            img[150:] = [69, 112, 65]
            a = i * 2 if scenario == "curve" else 0
            y = np.arange(150, 276)
            left = (217 - (y - 150) * 1.08 + a * ((y - 225) / 75) ** 2).astype(int)
            right = left + 78 + ((y - 150) * 2.16).astype(int)
            edges = [np.column_stack((s, y)).astype(np.int32) for s in (left, right)]
            poly = np.vstack([edges[0], edges[1][::-1]])
            cv2.fillPoly(img, [poly], (77, 77, 77))
            for edge in edges:
                cv2.polylines(img, [edge], False, (244, 244, 244), 4)
            if scenario == "night":
                img //= 4
            if scenario == "rain":
                for x, r in rng.integers((0, 0), (512, 288), (130, 2)):
                    cv2.line(img, (x, r), (x - 3, r + 9), (177, 177, 177))
            if scenario == "occlusion" and 3 <= i <= 6:
                img[150:, :240] = 52
            if scenario == "intersection":
                for x in range(128, 390, 28):
                    img[203:229, x : x + 12] = 220
            if scenario == "dense":
                for x in range(92, 428, 58):
                    cv2.rectangle(
                        img, (x, 157 + i), (x + 52, 199 + i), (63, 31, 130), -1
                    )
            if scenario in {"pedestrian", "cyclist"}:
                x = 95 + 29 * i
                cv2.circle(img, (x, 153), 8, (32, 32, 32), -1)
                cv2.line(img, (x, 160), (x, 197), (32, 32, 32), 9)
                for dx in [-10, 10]:
                    cv2.line(img, (x, 195), (x + dx, 218), (30, 30, 30), 4)
                    if scenario == "cyclist":
                        cv2.circle(img, (x + dx * 2, 215), 13, (20, 20, 20), 3)
            enc.write(img, i * 9000)
        enc.close()


def geometry(root):
    path = root / "curve.mp4"
    road = Road()
    scores = []
    for i, (_, image) in enumerate(frames(path, inspect(path))):
        lanes, _, mask, _ = road.analyze(image, i / 10, [], Options())
        y, x = np.mgrid[:288, :512]
        left = (217 - (y - 150) * 1.08 + 2 * i * ((y - 225) / 75) ** 2).astype(int)
        right = left + 78 + ((y - 150) * 2.16).astype(int)
        gt = (y >= 150) & (y < 276) & (x >= left) & (x <= right)
        pred = np.zeros_like(image[:, :, 0])
        if mask:
            cv2.fillPoly(pred, [np.array(mask, np.int32)], 1)
        good = 0
        for lane in lanes:
            edge = left if lane.side == "left" else right
            good += sum(abs(px - edge[py, 0]) <= 5 for px, py in lane.points)
        scores.append([good / 24, (gt & pred).sum() / (gt | pred).sum()])
    print("curve point hit, surface IoU", np.mean(scores, axis=0))


def measure(path, truth, variant, quant):
    model = NanoDet(0.17)
    if variant != "cpu":
        cfg = ort.SessionOptions()
        cfg.log_severity_level = 3
        cfg.intra_op_num_threads = 2
        if variant == "int8":
            if quant is None or hashlib.sha256(quant.read_bytes()).hexdigest() != QUANT:
                raise ValueError("INT8 checksum mismatch")
            model.net = ort.InferenceSession(
                str(quant), cfg, providers=["CPUExecutionProvider"]
            )
        else:
            from weights import verified

            cfg.enable_profiling = True
            cfg.profile_file_prefix = str(path.parent / "profile")
            model.net = ort.InferenceSession(
                verified("nanodet"),
                cfg,
                providers=["CoreMLExecutionProvider", "CPUExecutionProvider"],
            )
    for stride in (1, 3):
        tp = fp = fn = switches = 0
        ids = {}
        motion = ImageMotion()
        by_class = {label: [] for label in LABELS}
        identities = {label: {} for label in LABELS}
        track = Tracker(0.35)
        elapsed = 0
        for i, (tick, img) in enumerate(frames(path, inspect(path))):
            if i % stride:
                continue
            start = perf_counter()
            det = model.infer(img)
            elapsed += perf_counter() - start
            matches = set()
            for d in track.update(
                det, tick / 90000, motion.estimate(img, tick / 90000)
            ):
                if (
                    d.label in matches
                    or d.label not in truth[i]
                    or iou(np.array(d.box), truth[i][d.label]) < 0.5
                ):
                    if d.label in by_class:
                        by_class[d.label].append((d.confidence, False))
                    fp += 1
                    continue
                by_class[d.label].append((d.confidence, True))
                counts = identities[d.label]
                counts[d.track] = counts.get(d.track, 0) + 1
                tp += 1
                matches.add(d.label)
                switches += ids.get(d.label, d.track) != d.track
                ids[d.label] = d.track
            fn += 2 - len(matches)
        # One GT identity per class, so maximizing matches is separable.
        idtp = sum(max(counts.values(), default=0) for counts in identities.values())
        aps = []
        for label, rows in by_class.items():
            ranked = [hit for _, hit in sorted(rows, key=lambda r: -r[0])]
            cumulative = np.cumsum(ranked)
            precision = cumulative / np.arange(1, len(ranked) + 1)
            recall = cumulative / (30 / stride)
            aps.append(
                np.mean(
                    [
                        precision[recall >= r].max(initial=0)
                        for r in np.linspace(0, 1, 101)
                    ]
                )
            )
            print(label, sum(ranked), len(ranked), "AP50", round(aps[-1], 3))
        print(
            "mAP50",
            round(np.mean(aps), 3),
            "IDF1",
            round(2 * idtp / (2 * tp + fp + fn), 3),
        )
        print(
            variant,
            stride,
            "TP FP FN IDSW",
            tp,
            fp,
            fn,
            switches,
            "detector fps",
            round(30 / stride / elapsed, 2),
            "RSS MiB",
            peak_mb(),
        )
    if variant == "coreml":
        profile = json.loads(Path(model.net.end_profiling()).read_text())
        print(
            "profile providers",
            sorted(
                {r["args"].get("provider", "") for r in profile if r["cat"] == "Node"}
            ),
        )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("photo", type=Path)
    parser.add_argument(
        "--variant", choices=["cpu", "coreml", "int8", "suite"], default="suite"
    )
    parser.add_argument("--quant", type=Path)
    parser.add_argument("--save", type=Path)
    args = parser.parse_args()
    cv2.setNumThreads(1)
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        path = root / "source"
        labels = highway(args.photo, path)
        if args.variant != "suite":
            measure(path, labels, args.variant, args.quant)
            return
        road_cases(root)
        geometry(root)
        # The remaining scenes are stress fixtures, with no object accuracy claims.
        for case in sorted(root.glob("*.mp4")):
            road = Road()
            count = 0
            for tick, image in frames(case, inspect(case)):
                road.analyze(image, tick / 90000, [], Options())
                count += 1
            if count != 12:
                raise ValueError(f"Incomplete fixture {case.stem}")
            print(case.stem, count, "frames")

        metadata = inspect(path)
        start = perf_counter()
        stats = run(
            root,
            {
                "video_id": "benchmark",
                "job_id": "benchmark",
                "options": {},
                "metadata": metadata,
            },
            lambda **kw: None,
        )
        print("total seconds", perf_counter() - start, stats)
        if args.save:
            import shutil

            args.save.mkdir(exist_ok=True)
            for clip in root.glob("*.mp4"):
                shutil.copy(clip, args.save / clip.name)
            shutil.copy(path, args.save / "highway.mp4")
        if "videotoolbox" in av.codec.hwaccel.hwdevices_available():
            hw = av.codec.hwaccel.HWAccel(
                device_type="videotoolbox", allow_software_fallback=False
            )
            with av.open(str(path), hwaccel=hw) as v:
                pts = [float(f.time) for f in v.decode(video=0)]
                print(
                    "VideoToolbox",
                    v.streams.video[0].codec_context.is_hwaccel,
                    len(pts),
                )
                assert np.allclose(pts, [t / 90000 for t, _ in frames(path, metadata)])


if __name__ == "__main__":
    main()

"""One constrained child per probe or analysis. stdout is private progress IPC."""

import json
import os
import resource
import sys
import time
from pathlib import Path

DEFAULT_PEAK_MB = 3000
SAM3_PEAK_MB = int(os.environ.get("GEOVIDEO_SAM3_PEAK_MB", "10240"))


def peak_budget_mb(provider: str) -> float:
    if provider in ("sam3", "sam3.1"):
        return SAM3_PEAK_MB
    return float(os.environ.get("GEOVIDEO_PEAK_MB", str(DEFAULT_PEAK_MB)))


def sam3_frame_stride(mode: str) -> int:
    raw = (os.environ.get("GEOVIDEO_SAM3_FRAME_STRIDE") or "").strip()
    if raw:
        try:
            return max(1, int(raw))
        except ValueError:
            pass
    return 1


from media import CLOCK, Encoder, InvalidVideo, frames, inspect


# stdout is the progress channel. Library prints, including SAM's checkpoint notes, must not use it.
_PROGRESS = sys.stdout


def send(**values):
    print(json.dumps(values, allow_nan=False), file=_PROGRESS, flush=True)


def run(root, request, notify=send):
    clock = time.monotonic
    boot = clock()
    from collections import Counter

    import cv2

    from analysis_report import CATEGORIES, Report
    from models import (
        DetailNanoDet,
        NanoDet,
        Observation,
        Options,
        Provider,
        is_dashcam_foreground,
    )
    from render import Redactor, draw
    from scene import Events, Road
    from sensors import Sensors, dense_layers
    from temporal import Review
    from tracking import ImageMotion, Tracker
    from vision.road_provider import RoadVision
    from vision.sam3 import Sam3Dashcam
    from vision.yolo import YOLO11n

    cv2.setNumThreads(1)
    info = request["metadata"]
    opts = Options.model_validate(request["options"])
    fast = opts.mode == "fast"
    custom = opts.provider == "geovision"
    sensors = Sensors(root, opts, request["video_id"])
    review = Review(opts)
    model: Provider | None = None
    threshold = min(opts.confidence, 0.17)
    if custom:
        model = RoadVision(threshold)
    elif opts.provider == "yolo":
        model = YOLO11n(threshold)
    elif opts.provider == "sam3":
        # The 0.17 cap is for the small ONNX detectors. SAM needs the slider value.
        model = Sam3Dashcam(opts.confidence)
    elif opts.provider == "sam3.1":
        from vision.sam31 import Sam31Dashcam

        model = Sam31Dashcam(opts.confidence)
        model.track(root / "source", notify)
    elif opts.objects or opts.vehicles or opts.faces:
        model = (DetailNanoDet if opts.mode == "detail" else NanoDet)(threshold)
    privacy = (
        NanoDet(0.17)
        if opts.provider not in ("open-source", "sam3", "sam3.1")
        and (opts.faces or opts.vehicles)
        else None
    )

    tracker = Tracker(opts.confidence)
    redactor = Redactor(opts)
    motion = ImageMotion()
    scene = Road()
    cues = Events()
    preview = Encoder(root / "review.mp4", info)
    export = Encoder(root / "annotated.mp4", info)
    start = time.monotonic()
    stages = Counter(load=start - boot)
    last_report = start
    last = interval = None
    vfr = False
    inference = 0.0
    sam3_stride = sam3_frame_stride(opts.mode) if opts.provider == "sam3" else 1
    last_sam3_raw: list = []
    events = []
    pages = []
    version = model.version if model else "OpenCV road v1"
    with (root / "observations.ndjson").open("wb") as log:
        header = {
            **request,
            "schema_version": "1.1",
            "model_version": version,
            "device": "CPU",
            "metadata": dict(info),
        }
        if not opts.location:
            header["metadata"].pop("location", None)
        log.write((json.dumps(header) + "\n").encode())
        report = Report(root, header)
        prior = clock()
        for i, (tick, image) in enumerate(frames(root / "source", info)):
            stages["decode"] += clock() - prior
            t = float(tick * CLOCK)
            if last is not None:
                delta = tick - last
                if interval is None:
                    interval = delta
                elif abs(delta - interval) > 2:
                    vfr = True
            last = tick
            before = time.monotonic()
            if model and opts.provider == "sam3":
                if i % sam3_stride == 0 or not last_sam3_raw:
                    last_sam3_raw = model.infer(image)
                raw = last_sam3_raw
            elif model and opts.provider == "sam3.1":
                raw = model.infer(image)
            else:
                raw = model.infer(image) if model else []
            inference += time.monotonic() - before
            mark = clock()
            observed = [
                detection
                for detection in raw
                if not is_dashcam_foreground(detection, info["width"], info["height"])
            ]
            selected = (
                observed
                if opts.groups is None
                else [
                    d
                    for d in observed
                    if CATEGORIES.get(d.label, "Animals").lower() in opts.groups
                ]
            )
            shift = (
                motion.estimate(image, t, observed, opts.camera)
                if not fast and (opts.objects or opts.camera)
                else None
            )
            tracks = tracker.update(selected, t, shift) if opts.objects else []
            stages["tracking_flow"] += clock() - mark
            mark = clock()
            if custom:
                lines, center, polygon, lighting = model.decode(t)
                if not opts.lanes:
                    lines, center = [], []
                if not opts.surface:
                    polygon = []
            else:
                lines, center, polygon, lighting = scene.analyze(
                    image, t, observed, opts
                )
            stages["road_decode"] += clock() - mark
            mark = clock()
            sample, match = sensors.at(t)
            stages["position"] += clock() - mark
            mark = clock()
            measurements = (
                {}
                if fast
                else review.update(
                    image,
                    t,
                    i,
                    tracks,
                    lines,
                    sample,
                    model.closeness if custom else None,
                )
            )
            if motion.pose:
                measurements["relative_pose"] = motion.pose
            stages["temporal"] += clock() - mark
            mark = clock()
            if custom and not fast:
                measurements.update(dense_layers(model, opts))
            stages["dense_maps"] += clock() - mark
            found = [] if fast else cues.update(tracks, t, info["width"])
            if found and len(events) < 500:
                events.append([t, found])
            mark = clock()
            obs = Observation(
                video_id=request["video_id"],
                session_id=request["job_id"],
                provider=opts.provider,
                model_version=version,
                frame_index=i,
                timestamp=t,
                measurements=measurements,
                calibration="supplied" if opts.camera else "unavailable",
                detections=tracks,
                image_shift_px=shift,
                boundaries=lines,
                estimated_center=center,
                surface_candidate=polygon,
                lighting=lighting,
                events=found,
            )
            sensors.observe(obs, sample, match)
            report.add(obs)
            if i % 120 == 0:
                pages.append([t, log.tell()])
            log.write((obs.model_dump_json() + "\n").encode())
            stages["index_audit"] += clock() - mark
            mark = clock()
            # Keep raw proposals for export privacy even if tracking rejects a box.
            redactor.apply(image, privacy.infer(image) if privacy else raw)
            stages["privacy"] += clock() - mark
            mark = clock()
            preview.write(image, tick)
            draw(image, obs, opts)
            export.write(image, tick)
            now = prior = clock()
            stages["render_encode"] += prior - mark
            if now - last_report > 0.35 or not i:
                if peak_mb() > peak_budget_mb(opts.provider):
                    raise InvalidVideo("Worker memory budget exceeded.")
                notify(
                    stage="Analyzing frames",
                    frames=i + 1,
                    video_time=t,
                    variable_rate=vfr,
                    model_version=version,
                )
                last_report = now
    notify(stage="Finalizing exports")
    mark = clock()
    preview.close()
    export.close()
    stages["render_encode"] += clock() - mark
    if model:
        stages["preprocessing"] = model.preprocess_s
        stages["onnx_graph"] = model.graph_s
        stages["detector_decode"] = inference - model.preprocess_s - model.graph_s
        model.close()
    (root / "index.json").write_text(json.dumps(pages))
    if privacy:
        privacy.close()
    survey = sensors.finish(review.events, last_frame_s=t)
    # Keep IPC bounded. Full event evidence is in the private job export.
    moments = sorted(
        events
        + [
            [e["start"], [e["type"]]]
            for e in review.events
            if e["type"] not in ("stop sign visible", "traffic light visible")
        ]
    )
    stats = {
        **survey,
        "stages_s": dict(stages),
        "stage": "Complete",
        "frames": i + 1,
        "video_time": t,
        "variable_rate": vfr,
        "events": [[ts, labels[:3]] for ts, labels in moments[:160]],
        "model_version": version,
        "inference_fps": (i + 1) / inference if model else None,
        "peak_mb": peak_mb(),
        "pipeline_seconds": time.monotonic() - start,
    }
    report.finish(stats, review.events)
    notify(**stats)
    return stats


def peak_mb():
    return round(
        resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        / (1024**2 if sys.platform == "darwin" else 1024),
        2,
    )


if __name__ == "__main__":
    sys.stdout = sys.stderr
    probe = sys.argv[1] == "inspect"
    root = Path(sys.argv[2])
    resource.setrlimit(resource.RLIMIT_CPU, (20, 21) if probe else (14400, 14401))
    resource.setrlimit(resource.RLIMIT_FSIZE, (4 * 1024**3,) * 2)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    try:
        if probe:
            send(metadata=inspect(root / "source"))
        else:
            run(root, json.loads((root / "request.json").read_text()))
    except InvalidVideo as e:
        send(error=str(e))
        sys.exit(1)
    except Exception as e:  # noqa: BLE001 - sanitize all codec and model exceptions at the IPC boundary
        send(
            error="Check the video and installed weights. Processing failed ("
            + type(e).__name__
            + ")."
        )
        sys.exit(1)

"""One constrained child per probe or analysis. stdout is private progress IPC."""

import json
import resource
import sys
import time
from pathlib import Path

from media import CLOCK, Encoder, InvalidVideo, frames, inspect


def send(**values):
    print(json.dumps(values, allow_nan=False), flush=True)


def run(root, request, notify=send):
    import cv2

    from models import NanoDet, Observation, Options, Provider
    from render import Redactor, draw
    from scene import Events, Road
    from sensors import Sensors, dense_layers
    from temporal import Review
    from tracking import ImageMotion, Tracker
    from vision.provider import LocalVision

    cv2.setNumThreads(1)
    info = request["metadata"]
    opts = Options.model_validate(request["options"])
    custom = opts.provider == "geovision"
    sensors = Sensors(root, opts, request["video_id"])
    review = Review(opts)
    model: Provider | None = None
    if custom:
        model = LocalVision(min(opts.confidence, 0.17))
    elif opts.objects or opts.vehicles or opts.faces:
        model = NanoDet(min(opts.confidence, 0.17))
    privacy = NanoDet(0.17) if custom and (opts.faces or opts.vehicles) else None
    tracker = Tracker(opts.confidence)
    redactor = Redactor(opts)
    motion = ImageMotion()
    scene = Road()
    cues = Events()
    preview = Encoder(root / "review.mp4", info)
    export = Encoder(root / "annotated.mp4", info)
    start = time.monotonic()
    last_report = start
    last = interval = None
    vfr = False
    inference = 0.0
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
        for i, (tick, image) in enumerate(frames(root / "source", info)):
            t = float(tick * CLOCK)
            if last is not None:
                delta = tick - last
                if interval is None:
                    interval = delta
                elif abs(delta - interval) > 2:
                    vfr = True
            last = tick
            before = time.monotonic()
            raw = model.infer(image) if model else []
            inference += time.monotonic() - before
            shift = (
                motion.estimate(image, t, raw, opts.camera)
                if opts.objects or opts.camera
                else None
            )
            tracks = tracker.update(raw, t, shift) if opts.objects else []
            if custom:
                lines, center, polygon, lighting = model.decode(t)
                if not opts.lanes:
                    lines, center = [], []
                if not opts.surface:
                    polygon = []
            else:
                lines, center, polygon, lighting = scene.analyze(image, t, raw, opts)
            sample, match = sensors.at(t)
            measurements = review.update(
                image, t, i, tracks, lines, sample, model.closeness if custom else None
            )
            if motion.pose:
                measurements["relative_pose"] = motion.pose
            if custom:
                measurements.update(dense_layers(model, opts))
            found = cues.update(tracks, t, info["width"])
            if found and len(events) < 500:
                events.append([t, found])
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
            if i % 120 == 0:
                pages.append([t, log.tell()])
            log.write((obs.model_dump_json() + "\n").encode())
            redactor.apply(image, privacy.infer(image) if privacy else raw)
            preview.write(image, tick)
            draw(image, obs)
            export.write(image, tick)
            now = time.monotonic()
            if now - last_report > 0.35 or not i:
                if peak_mb() > 3000:
                    raise InvalidVideo("Worker memory budget exceeded.")
                notify(
                    frames=i + 1, video_time=t, variable_rate=vfr, model_version=version
                )
                last_report = now
    preview.close()
    export.close()
    if model:
        model.close()
    (root / "index.json").write_text(json.dumps(pages))
    if privacy:
        privacy.close()
    survey = sensors.finish(review.events)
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
        "frames": i + 1,
        "video_time": t,
        "variable_rate": vfr,
        "events": [[ts, labels[:3]] for ts, labels in moments[:160]],
        "model_version": version,
        "inference_fps": (i + 1) / inference if model else None,
        "peak_mb": peak_mb(),
        "pipeline_seconds": time.monotonic() - start,
    }
    notify(**stats)
    return stats


def peak_mb():
    return round(
        resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        / (1024**2 if sys.platform == "darwin" else 1024),
        2,
    )


if __name__ == "__main__":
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

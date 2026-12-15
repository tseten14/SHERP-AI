"""Decode a local Studio clip and report corner tracking, without loading a model."""
import argparse
import json

import cv2
import numpy as np


def measure(path):
    capture = cv2.VideoCapture(str(path))
    first = last = None
    count = 0
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if first is None:
                first = frame
            last = frame
            count += 1
    finally:
        capture.release()
    if count < 2 or fps <= 0 or first.shape[0] <= 22:
        raise ValueError("Expected a decodable Studio video")
    metrics = dict(width=first.shape[1], height=first.shape[0], frames=count, fps=fps,
                   seconds=count/fps, corners=0, tracked=0)
    # Exclude the burnt-in disclosure from feature detection.
    a, b = (cv2.cvtColor(frame[:-22], cv2.COLOR_BGR2GRAY) for frame in (first, last))
    corners = cv2.goodFeaturesToTrack(a, 300, .01, 9)
    if corners is None:
        return metrics
    tracked, status, _ = cv2.calcOpticalFlowPyrLK(a, b, corners, None)
    keep = status.ravel() == 1
    source, target = corners[keep], tracked[keep]
    metrics.update(corners=len(corners), tracked=len(target))
    if len(target) < 4:
        return metrics
    homography, mask = cv2.findHomography(source, target, cv2.RANSAC, 3)
    if homography is None:
        return metrics
    residual = np.linalg.norm(cv2.perspectiveTransform(source, homography)-target, axis=-1)
    metrics.update(inliers=int(mask.sum()), median_px=float(np.median(residual)),
                   p90_px=float(np.percentile(residual, 90)))
    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip")
    print(json.dumps(measure(parser.parse_args().clip), indent=2))

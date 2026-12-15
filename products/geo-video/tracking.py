"""Session-local two-pass association using elapsed time and class gates."""

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment


def iou(a, b):
    """One predicted box against one or many observed boxes."""

    def area(box):
        return np.maximum(0, box[..., 2:] - box[..., :2]).prod(axis=-1)

    overlap = np.maximum(
        0, np.minimum(a[2:], b[..., 2:]) - np.maximum(a[:2], b[..., :2])
    ).prod(axis=-1)
    return overlap / np.maximum(1, area(a) + area(b) - overlap)


def relative_pose(a, b, camera, width, height):
    """Camera movement in previous camera axes. Reject weak or planar geometry."""
    if camera is None or len(a) < 32:
        return None
    if np.ptp(a[:, 0]) < width * 0.4 or np.ptp(a[:, 1]) < height * 0.25:
        return None
    focal = camera.focal_px
    intrinsics = np.array(
        [
            [focal, 0, width * camera.center_fraction],
            [0, focal, height / 2],
            [0, 0, 1.0],
        ]
    )
    threshold = max(1.0, width / 640)
    try:
        _, planar = cv2.findHomography(a, b, cv2.RANSAC, threshold * 1.5, maxIters=250)
        if planar is None or planar.mean() > 0.85:
            return None
        essential, mask = cv2.findEssentialMat(
            a, b, intrinsics, cv2.RANSAC, 0.995, threshold, maxIters=300
        )
        if essential is None or essential.shape != (3, 3):
            return None
        n, r, t, mask = cv2.recoverPose(essential, a, b, intrinsics, mask=mask)
    except cv2.error:
        return None
    if n < 24 or n < 0.65 * len(a) or n <= np.count_nonzero(planar):
        return None
    angle = cv2.Rodrigues(r.T)[0].ravel()
    if (
        not np.isfinite(angle).all()
        or not np.isfinite(t).all()
        or np.linalg.norm(angle) > 0.25
    ):
        return None
    return {
        "direction_unit": (-r.T @ t).ravel().round(4).tolist(),
        "rotation_vector_rad": angle.round(5).tolist(),
        "inliers": n,
        "samples": len(a),
        "quality": "two-view estimate, unknown scale, assumes undistorted pinhole",
    }


class ImageMotion:
    """Robust dominant frame displacement. No calibration or metric speed."""

    def __init__(self):
        self.previous = None
        self.last = 0
        self.pose = None

    def estimate(self, image, t, detections=(), camera=None):
        self.pose = None
        h, w = image.shape[:2]
        gray = cv2.cvtColor(cv2.resize(image, (320, 180)), cv2.COLOR_BGR2GRAY)
        old, dt = self.previous, t - self.last
        self.previous, self.last = gray, t
        if old is None or not 0 < dt <= 0.35:
            return None
        mask = np.full_like(old, 255)
        for d in detections:
            x, y, r, b = np.rint(
                np.array(d.box) * [320 / w, 180 / h, 320 / w, 180 / h]
            ).astype(int)
            mask[max(0, y - 4) : b + 4, max(0, x - 4) : r + 4] = 0
        points = cv2.goodFeaturesToTrack(old, 100, 0.02, 9, mask=mask)
        if points is None or len(points) < 12:
            return None
        end, status, error = cv2.calcOpticalFlowPyrLK(
            old, gray, points, None, winSize=(15, 15), maxLevel=2
        )
        valid = (status[:, 0] == 1) & (error[:, 0] < 18)
        if valid.sum() < 12:
            return None
        if camera is not None:
            scale = np.array([w / 320, h / 180])
            self.pose = relative_pose(
                points[valid, 0] * scale, end[valid, 0] * scale, camera, w, h
            )
        shifts = (end - points)[valid, 0]
        delta = np.median(shifts, axis=0)
        if np.median(np.linalg.norm(shifts - delta, axis=1)) > 4:
            return None
        return (delta * np.array([w / 320, h / 180])).round(3).tolist()


class Tracker:
    def __init__(self, threshold):
        self.active = {}
        self.next_id = 1
        self.camera = np.zeros(4)
        self.threshold = threshold

    def update(self, detections, t, displacement=None):
        if displacement is not None:
            self.camera += np.tile(displacement, 2)
        self.active = {k: v for k, v in self.active.items() if t - v[0] <= 0.65}
        available = list(self.active)
        result = []
        for strong in (True, False):
            candidates = [
                d for d in detections if (d.confidence >= self.threshold) == strong
            ]
            if not candidates:
                continue
            scores = np.zeros((len(available), len(candidates)))
            boxes = np.asarray([d.box for d in candidates])
            labels = np.asarray([d.label for d in candidates])
            for i, k in enumerate(available):
                prev, old, velocity, origin = self.active[k]
                prediction = (
                    np.array(old.box) + velocity * (t - prev) + self.camera - origin
                )
                scores[i] = iou(prediction, boxes) * (labels == old.label)
            scores[scores < 0.22] = 0
            rows, cols = linear_sum_assignment(scores, maximize=True)
            matches = {
                j: available[i] for i, j in zip(rows, cols) if scores[i, j] >= 0.22
            }
            for j, d in enumerate(candidates):
                if j in matches:
                    key = matches[j]
                    available.remove(key)
                    prev, old, velocity, origin = self.active[key]
                    d.trajectory = old.trajectory[-11:]
                    velocity = 0.4 * velocity + 0.6 * (
                        np.array(d.box) - old.box - (self.camera - origin)
                    ) / max(0.001, t - prev)
                    d.first_seen = old.first_seen
                elif strong:
                    key = self.next_id
                    self.next_id += 1
                    velocity = np.zeros(4)
                    d.first_seen = t
                else:
                    continue
                x, y, r, b = d.box
                d.trajectory.append(((x + r) // 2, (y + b) // 2))
                d.track = key
                result.append(d)
                self.active[key] = (t, d, velocity, self.camera.copy())
        return result

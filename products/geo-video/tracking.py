"""Session-local two-pass association using elapsed time and class gates."""

import numpy as np
from scipy.optimize import linear_sum_assignment


def iou(a, b):
    area = lambda d: np.maximum(0, d[2:] - d[:2]).prod()
    overlap = area(np.r_[np.maximum(a[:2], b[:2]), np.minimum(a[2:], b[2:])])
    return overlap / max(1, area(a) + area(b) - overlap)


class Tracker:
    def __init__(self, threshold):
        self.active = {}
        self.next_id = 1
        self.threshold = threshold

    def update(self, detections, t):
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
            for i, k in enumerate(available):
                prev, old, velocity = self.active[k]
                prediction = np.array(old.box) + velocity * (t - prev)
                for j, d in enumerate(candidates):
                    if old.label == d.label:
                        scores[i, j] = iou(prediction, np.array(d.box))
            rows, cols = linear_sum_assignment(scores, maximize=True)
            matches = {
                j: available[i] for i, j in zip(rows, cols) if scores[i, j] >= 0.22
            }
            for j, d in enumerate(candidates):
                if j in matches:
                    key = matches[j]
                    available.remove(key)
                    prev, old, velocity = self.active[key]
                    velocity = 0.4 * velocity + 0.6 * (np.array(d.box) - old.box) / max(
                        0.001, t - prev
                    )
                    d.first_seen = old.first_seen
                elif strong:
                    key = self.next_id
                    self.next_id += 1
                    velocity = np.zeros(4)
                    d.first_seen = t
                else:
                    continue
                d.track = key
                result.append(d)
                self.active[key] = (t, d, velocity)
        return result

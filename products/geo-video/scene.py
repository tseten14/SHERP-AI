"""Conservative road appearance, visible paint and temporal review cues."""

import cv2
import numpy as np

from models import Boundary


class Road:
    def __init__(self):
        self.history = {}
        self.last = None

    def analyze(self, image, t, objects, options):
        h, w = image.shape[:2]
        small = cv2.resize(image, (512, 288))
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        lighting = []
        if gray.mean() < 52:
            lighting.append("low light")
        if gray.mean() > 115:
            lighting.append("bright scene")
        if (gray > 248).mean() > 0.08:
            lighting.append("possible glare")
        if gray.std() < 22:
            lighting.append("low contrast")
        if self.last is not None and t - self.last > 0.35:
            self.history.clear()
        self.last = t
        scale = np.array([w / 512, h / 288])

        def pixels(points):
            return (
                np.clip(np.rint(points * scale), 0, [w - 1, h - 1]).astype(int).tolist()
            )

        exclude = np.zeros_like(gray)
        for d in objects:
            x, y, r, b = np.round(np.array(d.box) / np.tile(scale, 2)).astype(int)
            exclude[y:b, x:r] = 255
        yellow = cv2.inRange(hsv, (12, 70, 110), (40, 255, 255))
        white = cv2.inRange(hsv, (0, 0, 165), (179, 75, 255))
        paint = (white | yellow) & ~exclude
        paint[:146] = 0
        paint[276:] = 0
        # Require local contrast. Keep only observed portions of sloping runs.
        contrast = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, np.ones((17, 23), np.uint8))
        paint[contrast < 24] = 0
        boundaries = []
        for side, sign in (("left", -1), ("right", 1)):
            mask = paint.copy()
            if sign < 0:
                mask[:, 256:] = 0
            else:
                mask[:, :256] = 0
            best = None
            for contour in cv2.findContours(
                mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE
            )[0]:
                x, y, width, height = cv2.boundingRect(contour)
                if height < 23 or width > height * 3 or y + height < 181:
                    continue
                pts = contour[:, 0, :]
                ys = np.linspace(y + 2, y + height - 3, 12).astype(int)
                xs = np.array([np.median(pts[pts[:, 1] == row, 0]) for row in ys])
                if sign * (xs[-1] - xs[0]) < height * 0.15:
                    continue
                fit = np.polyval(np.polyfit(ys, xs, 2), ys)
                if np.max(abs(xs - fit)) > 6:
                    continue
                if best is None or height > best[0]:
                    best = height, fit, ys
            if best is None:
                self.history.pop(side, None)
                continue
            height, xs, ys = best
            if side in self.history:
                ox, oy = self.history[side]
                near = (ys >= oy.min()) & (ys <= oy.max())
                prev = np.interp(ys, oy, ox)
                xs = np.where(near & (abs(prev - xs) < 16), xs * 0.65 + prev * 0.35, xs)
            self.history[side] = xs, ys
            samples = yellow[ys, np.clip(xs.astype(int), 0, 511)]
            light = white[ys, np.clip(xs.astype(int), 0, 511)]
            marking = (
                "yellow"
                if samples.mean() > 100
                else "white"
                if light.mean() > 100
                else "unknown"
            )
            boundaries.append(
                Boundary(
                    side=side,
                    points=pixels(np.column_stack((xs, ys))),
                    confidence=round(min(0.95, height / 130), 3),
                    marking=marking,
                )
            )
        center = []
        if len(boundaries) == 2:
            lx, ly = self.history["left"]
            rx, ry = self.history["right"]
            a, b = max(ly.min(), ry.min()), min(ly.max(), ry.max())
            if b > a:
                yy = np.linspace(a, b, 10)
                center = pixels(
                    np.column_stack(
                        ((np.interp(yy, ly, lx) + np.interp(yy, ry, rx)) / 2, yy)
                    )
                )
        polygon = []
        if options.surface:
            # Bottom-connected color component, never a navigability assertion.
            ref = np.median(small[232:253, 235:277], axis=(0, 1))
            similar = (np.max(abs(small - ref), axis=2) < 34).astype(np.uint8)
            similar[:154] = 0
            similar[275:] = 0
            similar[(exclude | paint) > 0] = 0
            if center:
                rows = np.arange(288)
                cols = np.arange(512)[None, :]
                inside = (cols >= np.interp(rows, ly, lx)[:, None]) & (
                    cols <= np.interp(rows, ry, rx)[:, None]
                )
                similar[~inside] = 0
                similar[(rows < a) | (rows > b)] = 0
            _, labels, stats, _ = cv2.connectedComponentsWithStats(similar)
            k = labels[241, 256]
            if k and 1400 < stats[k, 4] < 56000 and np.ptp(ref) < 50:
                c = max(
                    cv2.findContours(
                        (labels == k).astype(np.uint8),
                        cv2.RETR_EXTERNAL,
                        cv2.CHAIN_APPROX_SIMPLE,
                    )[0],
                    key=cv2.contourArea,
                )
                polygon = pixels(cv2.approxPolyDP(c, 2, True)[:, 0, :])
        return (
            boundaries if options.lanes else [],
            center if options.lanes else [],
            polygon,
            lighting or ["unknown"],
        )


class Events:
    def __init__(self):
        self.last = {}
        self.seen = set()

    def update(self, objects, t, width):
        events = []
        for d in objects:
            x, _, r, _ = d.box
            u = (x + r) / (2 * width)
            previous = self.last.get(d.track)
            event = None
            if d.track not in self.seen and t - d.first_seen >= 0.15:
                if d.label in ("stop sign", "traffic light"):
                    event = f"{d.label} visible · #{d.track}"
                elif (
                    d.label in ("person", "bicycle")
                    and previous is not None
                    and (u - 0.5) * (previous - 0.5) <= 0
                    and u != previous
                ):
                    event = f"{d.label} crossed image center · #{d.track}"
                if event:
                    events.append(event)
                    self.seen.add(d.track)
            self.last[d.track] = u
        return events

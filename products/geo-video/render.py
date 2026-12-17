import cv2
import numpy as np

from weights import verified


def blur(image, box):
    h, w = image.shape[:2]
    x, y, r, b = box
    dx, dy = max(3, (r - x) // 6), max(3, (b - y) // 6)
    crop = image[max(0, y - dy) : min(h, b + dy), max(0, x - dx) : min(w, r + dx)]
    if crop.size:
        small = cv2.resize(crop, (5, 5), interpolation=cv2.INTER_AREA)
        crop[:] = cv2.resize(cv2.GaussianBlur(small, (3, 3), 1), crop.shape[1::-1])


class Redactor:
    def __init__(self, options):
        self.vehicles = options.vehicles
        self.face = (
            cv2.FaceDetectorYN.create(verified("yunet"), "", (320, 320), 0.65)
            if options.faces
            else None
        )
        self.plate = (
            cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_russian_plate_number.xml"
            )
            if options.plates
            else None
        )
        if self.plate is not None and self.plate.empty():
            raise ValueError("Plate cascade unavailable")

    def apply(self, image, objects):
        h, w = image.shape[:2]
        scale = min(1, 960 / max(h, w))
        size = round(w * scale), round(h * scale)
        small = image if size == (w, h) else cv2.resize(image, size)
        regions = []
        if self.face is not None:
            if getattr(self, "_size", None) != size:
                self.face.setInputSize(size)
                self._size = size
            _, faces = self.face.detect(small)
            if faces is not None:
                regions.extend(faces[:, :4])
        if self.plate is not None:
            regions.extend(
                self.plate.detectMultiScale(
                    cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), 1.12, 4, minSize=(20, 7)
                )
            )
        for x, y, bw, bh in regions:
            blur(image, np.rint(np.array([x, y, x + bw, y + bh]) / scale).astype(int))
        for d in objects:
            x, y, r, b = d.box
            if self.face is not None and d.label == "person":
                blur(image, (x, y, r, y + (b - y) // 3))
            if self.vehicles and d.label in (
                "car",
                "truck",
                "bus",
                "motorcycle",
            ):
                blur(image, (x, y + int((b - y) * 0.48), r, b))


# One color per instance, matching the SAM 3 playground silhouettes.
MASK_COLORS = (
    (255, 214, 62),
    (107, 255, 124),
    (216, 79, 255),
    (32, 176, 255),
    (255, 125, 77),
    (74, 225, 255),
    (252, 132, 192),
    (80, 140, 255),
)


def paint_instance_masks(image, detections):
    """Fill and trace each SAM silhouette. Other detectors keep their boxes."""
    layer = image.copy()
    painted = False
    thickness = max(2, image.shape[1] // 280)
    for index, detection in enumerate(detections):
        if len(detection.outline) < 3:
            continue
        color = MASK_COLORS[(detection.track or index) % len(MASK_COLORS)]
        polygon = np.array(detection.outline, np.int32)
        cv2.fillPoly(layer, [polygon], color)
        painted = True
    if painted:
        cv2.addWeighted(layer, 0.42, image, 0.58, 0, dst=image)
    for index, detection in enumerate(detections):
        if len(detection.outline) < 3:
            continue
        color = MASK_COLORS[(detection.track or index) % len(MASK_COLORS)]
        polygon = np.array(detection.outline, np.int32)
        cv2.polylines(image, [polygon], True, color, thickness, cv2.LINE_AA)


def draw(image, obs, options=None):
    thickness = max(2, image.shape[1] // 600)
    paint_instance_masks(image, obs.detections)
    if obs.surface_candidate and (not options or options.export_surface):
        layer = image.copy()
        cv2.fillPoly(layer, [np.array(obs.surface_candidate, np.int32)], (190, 188, 30))
        cv2.addWeighted(layer, 0.27, image, 0.73, 0, dst=image)
    for line in obs.boundaries if not options or options.export_lanes else ():
        cv2.polylines(
            image, [np.array(line.points, np.int32)], False, (50, 210, 255), thickness
        )
    if obs.estimated_center and (not options or options.export_lanes):
        for point in obs.estimated_center:
            cv2.circle(image, point, thickness, (255, 255, 255), -1)
    for d in obs.detections:
        x, y, r, b = d.box
        label = f"{d.label} #{d.track} {d.confidence:.0%}"
        if options and options.export_trails and len(d.trajectory) > 1:
            cv2.polylines(
                image,
                [np.array(d.trajectory, np.int32)],
                False,
                (60, 192, 250),
                thickness,
            )
        if len(d.outline) >= 3:
            pass
        elif not options or options.export_boxes:
            cv2.rectangle(image, (x, y), (r, b), (255, 224, 72), thickness)
        if options and not options.export_labels:
            continue
        at = (x, max(16, y - 5))
        for color, stroke in [
            ((0, 0, 0), thickness + 2),
            ((255, 250, 220), thickness - 1),
        ]:
            cv2.putText(
                image,
                label,
                at,
                cv2.FONT_HERSHEY_SIMPLEX,
                thickness * 0.25,
                color,
                stroke,
                cv2.LINE_AA,
            )

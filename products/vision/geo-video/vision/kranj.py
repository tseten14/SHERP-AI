"""Held-out, manually annotated road users in two windows of one Slovenian drive.
Renato Lozinšek, On the Road: Driving through Kranj (CC BY 3.0). See DATASETS.md.
"""

import hashlib
import urllib.request

import av
import cv2

from .data import LAB

URL = "https://upload.wikimedia.org/wikipedia/commons/7/71/On_the_Road-_Driving_through_Kranj.webm"
DIGEST = "99c4085e4810885047b4d3012dfed7e43aedd7fb0fbc6c635ff2af7404701e18"
FILE = LAB / "kranj.part"
# At 640x360, y measured relative to the crop starting at 176. Only moving
# passenger vehicles on this carriageway are scored. Vans are ignored.
LABELS = {
    330: [(1, 293, 24, 310, 39), (2, 236, 24, 258, 41)],
    336: [(1, 294, 24, 310, 39), (2, 222, 23, 249, 43)],
    342: [(1, 294, 23, 311, 39), (2, 205, 22, 239, 47)],
    348: [(1, 294, 23, 311, 39), (2, 166, 21, 215, 53)],
    354: [(1, 294, 23, 311, 39), (2, 102, 19, 178, 64)],
    360: [(1, 294, 23, 311, 39), (2, 0, 12, 100, 82)],
    420: [(1, 290, 24, 309, 41), (3, 254, 24, 273, 38)],
    426: [(1, 289, 24, 309, 41), (3, 248, 23, 271, 40)],
    432: [(1, 289, 23, 309, 41), (3, 237, 23, 262, 42)],
    438: [(1, 289, 23, 309, 41), (3, 222, 23, 253, 45)],
    444: [(1, 289, 23, 309, 41), (3, 205, 22, 244, 49)],
    450: [(1, 289, 23, 309, 41), (3, 155, 21, 219, 61)],
    456: [(1, 289, 23, 309, 41), (3, 61, 17, 172, 80)],
    462: [(1, 289, 23, 309, 41), (3, 0, 12, 41, 104)],
    468: [(1, 289, 23, 309, 41)],
}


def verify():
    if hashlib.sha256(FILE.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Unexpected Kranj bytes")


def acquire():
    LAB.mkdir(exist_ok=True)
    if not FILE.exists():
        req = urllib.request.Request(
            URL,
            headers={
                "Range": "bytes=0-11999999",
                "User-Agent": "SherpAI GeoVideo evaluation/1.0 (local computer vision research)",
            },
        )
        with urllib.request.urlopen(req, timeout=45) as response:
            data = response.read(12000000)
        if hashlib.sha256(data).hexdigest() != DIGEST:
            raise ValueError("Unexpected Kranj excerpt")
        FILE.write_bytes(data)
    verify()


def footage():
    verify()
    with av.open(str(FILE)) as video:
        for i, frame in enumerate(video.decode(video=0)):
            if i > max(LABELS):
                break
            if i in LABELS:
                yield (
                    frame.time,
                    cv2.resize(frame.to_ndarray(format="bgr24"), (640, 360)),
                    [(0, x, y + 176, r, b + 176, k) for k, x, y, r, b in LABELS[i]],
                )


if __name__ == "__main__":
    acquire()

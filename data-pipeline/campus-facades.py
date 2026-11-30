"""Rectify two w_lemay architectural photographs to facade material patches.

Download the two CC BY-SA 2.0 originals listed in geography.md. Coordinates
are control points in each photograph's preview frame. The 3D geometry uses
the matching patches in campus-landmarks.ts. No remote runtime dependencies.
"""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path

import numpy as np
from PIL import Image


def rectify(image, preview_width, quad, output):
    width, height = output
    scale = image.width / preview_width
    # Inverse projective mapping: destination patch pixel -> source image pixel.
    a, b = [], []
    for (x, y), (sx, sy) in zip(
        [(0, 0), (width, 0), (width, height), (0, height)], quad
    ):
        u, v = sx * scale, sy * scale
        a.extend(
            [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        )
        b.extend([u, v])
    return image.transform(
        output,
        Image.Transform.PERSPECTIVE,
        np.linalg.solve(a, b),
        Image.Resampling.BICUBIC,
    )


def bake(angell, burton, output):
    atlas = Image.new("RGBA", (2048, 2048), (147, 142, 128))
    a = Image.open(angell).convert("RGB")
    b = Image.open(burton).convert("RGB")
    assert a.size == (3955, 2966) and b.size == (
        2943,
        3924,
    ), "Use the archived original image resolution."
    patches = [
        (a, 865, (4, 4, 2044, 584), [(76, 85), (743, 72), (747, 289), (65, 295)]),
        (a, 865, (4, 596, 474, 1696), [(390, 311), (430, 310), (433, 573), (388, 573)]),
        (
            a,
            865,
            (490, 596, 960, 1696),
            [(477, 310), (514, 310), (517, 570), (478, 570)],
        ),
        (
            b,
            615,
            (980, 596, 2044, 1696),
            [(200, 383), (439, 374), (483, 811), (168, 811)],
        ),
        (
            b,
            615,
            (4, 1728, 1020, 2044),
            [(228, 151), (397, 145), (414, 245), (211, 251)],
        ),
        (
            a,
            865,
            (1040, 1728, 1538, 2044),
            [(403, 110), (552, 109), (551, 126), (401, 128)],
        ),
    ]
    patches.append(
        (
            b,
            615,
            (1555, 1728, 2044, 2044),
            [(209, 251), (422, 243), (441, 376), (197, 383)],
        )
    )
    for img, preview, (x0, y0, x1, y1), corners in patches:
        patch = rectify(img, preview, corners, (x1 - x0, y1 - y0))
        if x0 == 1555:
            # Retain the photographed stone and clockwork. Pixels inside the
            # five dark apertures can reveal the modeled chamber from oblique views.
            rgb = np.asarray(patch).astype(float)
            light = np.mean(rgb, axis=2)
            alpha = np.uint8(np.clip((light - 32) / 22, 0, 1) * 255)
            patch = patch.convert("RGBA")
            patch.putalpha(Image.fromarray(alpha))
        atlas.paste(patch, (x0, y0))
        # Mip levels may reach beyond the selected patch at long distance.
        atlas.paste(
            patch.crop((0, 0, 1, patch.height)).resize((4, patch.height)), (x0 - 4, y0)
        )
        atlas.paste(
            patch.crop((patch.width - 1, 0, patch.width, patch.height)).resize(
                (4, patch.height)
            ),
            (x1, y0),
        )
        atlas.paste(
            patch.crop((0, 0, patch.width, 1)).resize((patch.width, 4)), (x0, y0 - 4)
        )
        atlas.paste(
            patch.crop((0, patch.height - 1, patch.width, patch.height)).resize(
                (patch.width, 4)
            ),
            (x0, y1),
        )
    atlas.save(output, format="WEBP", quality=90, method=6)
    for path in (angell, burton, output):
        print(path.name, sha256(path.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for name in ("angell", "burton", "output"):
        parser.add_argument(name, type=Path)
    a = parser.parse_args()
    bake(a.angell, a.burton, a.output)

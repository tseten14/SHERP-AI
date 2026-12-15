"""Render fixed-scale panels from the three preselected frames in each study."""

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import numpy as np
from matplotlib import pyplot as plt


def figure(root, name):
    runs = root / "runs"
    count = json.loads((runs / f"{name}.json").read_text())["original"]["frames"]
    frames = [0, count // 2, count - 1]
    fig, axes = plt.subplots(3, 6, figsize=(16, 7.8))
    fig.subplots_adjust(
        left=0.03, right=0.985, top=0.85, bottom=0.124, wspace=0.04, hspace=0.08
    )
    fig.patch.set_facecolor("#101921")
    for line, idx in enumerate(frames):
        with np.load(runs / f"{name}-{idx}.npz") as data:
            observed = data["observed"].astype(float)
            old, new = data["original"], data["spatial"]
            for col, array in enumerate(
                [data["rgb"], observed, old, new, new - observed, data["radius"]]
            ):
                ax = axes[line, col]
                ax.axis("off")
                if col == 0:
                    ax.imshow(array)
                elif col == 4:
                    diff = ax.imshow(array, cmap="RdBu_r", vmin=-100, vmax=100)
                elif col == 5:
                    margin = ax.imshow(array, cmap="viridis", vmin=0, vmax=125)
                else:
                    value = ax.imshow(array, cmap="inferno", vmin=0, vmax=255)
                if col in (2, 3):
                    ax.text(
                        0.03,
                        0.04,
                        f"RMSE {np.sqrt(((array - observed) ** 2).mean()):.1f}",
                        transform=ax.transAxes,
                        color="white",
                        fontsize=9,
                        bbox={"facecolor": "black", "alpha": 0.7, "edgecolor": "none"},
                    )
                if not line:
                    ax.set_title(
                        [
                            "RGB",
                            "Observed LWIR",
                            "Original",
                            "Spatial model",
                            "Spatial − observed",
                            "Interval radius",
                        ][col],
                        color="white",
                        fontsize=12,
                        pad=9,
                    )
    for image, start, width in [
        (value, 0.205, 0.45),
        (diff, 0.69, 0.13),
        (margin, 0.85, 0.13),
    ]:
        bar = fig.colorbar(
            image,
            cax=fig.add_axes([start, 0.09, width, 0.012]),
            orientation="horizontal",
        )
        bar.ax.tick_params(colors="white", labelsize=9, length=0, pad=5)
    label = (
        "SegFly  ·  held-out scene 09"
        if name == "test"
        else (
            "Ann Arbor  ·  IronRed adaptation"
            if name == "corridor"
            else "Ann Arbor  ·  palette transfer audit"
        )
    )
    fig.text(0.03, 0.946, label, fontsize=19, weight="bold", color="white")
    fig.text(
        0.03,
        0.906,
        "Relative intensity on the 640 × 512 reference grid. Blue residuals indicate underestimation. The last panel shows the estimated ± radius.",
        fontsize=11,
        color="#dbe7ed",
    )
    credit = (
        "SegFly imagery by Gross et al. (2026), adapted under CC BY-NC-SA 4.0."
        if name == "test"
        else "Private local audit only. Approximate field alignment."
    )
    fig.text(
        0.03,
        0.019,
        f"{credit}    Frames {frames[0]}, {frames[1]}, {frames[2]} in evaluation order.    No temperature calibration.",
        fontsize=9,
        color="#c2d4da",
    )
    fig.savefig(runs / f"{name}.jpg", dpi=135, pil_kwargs={"quality": 92})
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("name", choices=["test", "ann-arbor", "corridor"])
    args = parser.parse_args()
    figure(args.root, args.name)

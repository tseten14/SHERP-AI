"""Rebuild paired screenshot sheets and measurement tables from the local captures."""
import json
from statistics import median
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
SCENES = ROOT / "scenes"
PHASES = ("before", "after")
GROUPS = {
    "street": ("downtown", "main-storefront", "campus", "residential"),
    "transport": ("highway", "fuller-bridge", "fuller-oblique", "briarwood-parking"),
    "light": ("campus-aerial", "wet-street", "night-street"),
}

def contact_sheets():
    font = ImageFont.load_default(size=17)
    width, height, label_height = 530, 280, 28
    for group, names in GROUPS.items():
        canvas = Image.new("RGB", (2*width, label_height + len(names)*(height+label_height)), "#202626")
        draw = ImageDraw.Draw(canvas)
        for col, label in enumerate(("Reality View · baseline", "Reality+ · candidate")):
            draw.text((col*width+9, 6), label, font=font, fill="white")
        for row, name in enumerate(names):
            y = label_height + row*(height+label_height)
            draw.text((8,y+2),name.replace("-"," ").title(),font=font,fill="#c4d1cd")
            for col, phase in enumerate(PHASES):
                with Image.open(SCENES/phase/(name+".jpg")) as image:
                    image.thumbnail((width,height),Image.Resampling.LANCZOS)
                    canvas.paste(image,(col*width+(width-image.width)//2,y+label_height))
        canvas.save(SCENES/(group+"-comparison.jpg"),quality=85,optimize=True)

def tables():
    data = [json.loads((SCENES/phase/"metrics.json").read_text()) for phase in PHASES]
    lookups = [{r["scene"]:r for r in d["results"]} for d in data]
    sections = ["# Matched rendering measurements", "",
        f"Production build IDs were `{data[0]['buildId']}` (Reality View) and `{data[1]['buildId']}` (Reality+). Chromium {data[1]['browser']} used the same saved camera, CSS viewport, field of view, scene center, weather and simulated local hour for each comparison. The columns show baseline → candidate.", "",
        "| View | Submitted FPS | p50 frame ms | p95 frame ms | p99 frame ms | 1% low FPS | GPU main-draw p95 ms |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |"]
    def pair(rows, get):
        return " → ".join(f"{get(r):,}" for r in rows)
    names = [name for vals in GROUPS.values() for name in vals]
    for name in names:
        rows=[d[name] for d in lookups]
        metrics=[lambda r:r["renderFps"],lambda r:r["intervalMs"]["p50"],lambda r:r["intervalMs"]["p95"],lambda r:r["intervalMs"]["p99"],lambda r:r["onePercentLowFps"],lambda r:r["gpuMainDrawMs"]["p95"]]
        sections.append("| "+name+" | "+" | ".join(pair(rows,f) for f in metrics)+" |")
    sections += ["", "| View | Draw calls | Triangles | GPU geometries / textures | Used JS heap MiB | Location acquisition ms |", "| --- | ---: | ---: | ---: | ---: | ---: |"]
    for name in names:
        rows=[d[name] for d in lookups]
        values = [pair(rows,lambda r:r["drawsMedian"]),pair(rows,lambda r:r["trianglesMedian"]),
                  " → ".join(f"{r['geometries']} / {r['textures']}" for r in rows),
                  pair(rows,lambda r:round(r["heapBytes"]/2**20,1)),pair(rows,lambda r:r["acquireMs"])]
        sections.append("| "+name+" | "+" | ".join(values)+" |")
    mismatches=[]
    for name in names:
        sizes=[]
        for phase in PHASES:
            with Image.open(SCENES/phase/(name+".jpg")) as frame:
                sizes.append(frame.size)
        if sizes[0]!=sizes[1]:
            mismatches.append(f"{name} ({sizes[0][0]} × {sizes[0][1]} → {sizes[1][0]} × {sizes[1][1]})")
    if mismatches:
        sections.extend(["", "The display viewport was fixed at 1280 × 800 CSS pixels and DPR 1. Native canvas frames retain application-selected adaptive rendering resolution. The following matched views had different internal image dimensions: "+", ".join(mismatches)+"."])
    heap_medians = [median(r["heapBytes"] for r in d["results"])/2**20 for d in data]
    encoded = [max(r["encodedBytes"] for r in d["results"])/2**20 for d in data]
    loaded = [max(r["resourceEntries"] for r in d["results"]) for d in data]
    sections += ["", f"Median sampled JavaScript heap across views increased from {heap_medians[0]:.0f} to {heap_medians[1]:.0f} MiB. The largest cumulative set of recorded real-world assets/API responses increased from {encoded[0]:.2f} MiB ({loaded[0]} entries) to {encoded[1]:.2f} MiB ({loaded[1]} entries). These are encoded same-origin resources, excluding responses outside the filter and byte counts the browser does not expose.", "",f"The first ready canvas took {data[0]['startupMs']:,} ms on the baseline and {data[1]['startupMs']:,} ms on the candidate. These are single loopback loads. Driver caches, browser cache and first shader compilation affect them. Added resource bytes are visible in the Resource Timing entries for each scene. Geometry and texture counts are Three.js resources. The browser does not expose total dedicated GPU memory. The JavaScript heap includes runtime allocations and garbage-collection fluctuations.","",
                 "Frame samples last 2.5 seconds per scene after settling. FPS is the measured interval between actual main-scene draw submissions. The 1% low is 1,000 divided by the mean slowest 1% frame duration. `EXT_disjoint_timer_query_webgl2` measures sampled main draws on the GPU and discards disjoint results. It excludes earlier offscreen passes such as reflections. No synthetic benchmark measures the full production experience. Local activity, including the endurance browser, can influence individual samples.","",
                 "[Baseline JSON](scenes/before/metrics.json) · [Candidate JSON](scenes/after/metrics.json) · [Camera matrices](scenes/camera-poses.json) · [Capture script](qa-scenes.mjs)"]
    (ROOT/"render-measurements.md").write_text("\n".join(sections)+"\n")

if __name__ == "__main__":
    contact_sheets()
    tables()

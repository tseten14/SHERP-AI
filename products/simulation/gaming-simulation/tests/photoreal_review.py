"""Build an offline comparison of matching Godot gallery, drive and weather captures."""

import argparse
from html import escape
import os
from pathlib import Path
from urllib.parse import quote

from PIL import Image
from gameplay_review import review

# The camera order and conditions come from native/free_roam/audit.gd and game.gd.
VIEWS = (
    "Downtown driving",
    "Driver cockpit",
    "Main Street intersection",
    "Central Campus",
    "Residential street",
    "Shopfront",
    "Flagship sedan",
    "Street trees",
    "Aerial overview",
    "Golden hour",
    "Night driving",
    "Wet street",
)
WEATHER = (
    "Clear",
    "Cloudy",
    "Golden hour",
    "Night",
    "Rain",
    "Light rain",
    "Fog",
    "Snow",
    "Night rain",
    "Twilight",
)

STYLE = """
:root{color-scheme:dark;--ink:#f7f4ed;--soft:#adb8c2;--accent:#ffbc60;--rule:#32404b}
*{box-sizing:border-box}
html{background:#0c1218;color:var(--ink);font:16px/1.45 -apple-system,BlinkMacSystemFont,sans-serif}
body{margin:auto;width:min(1500px,94%);padding:0 0 2rem}
a{color:inherit;text-decoration-color:#77828a;text-underline-offset:.27em}
a:hover,button:hover{color:var(--accent)}
:focus-visible{outline:3px solid var(--accent);outline-offset:4px}
header,nav,.row,.links,footer{display:flex;align-items:center;flex-wrap:wrap;gap:1.2rem}
header,.row,footer{justify-content:space-between}
header{padding:1.15rem 0;border-bottom:1px solid var(--rule);font-size:.94rem}
header b{display:flex;align-items:center;gap:.8rem}
header b:before{content:"";width:1.3rem;height:.9rem;background:repeating-linear-gradient(var(--accent) 0 2px,transparent 2px 6px);border-radius:50%}
nav a{text-decoration:none;color:var(--soft)}
h1,h2,h3,p,figure{margin:0}
h1,h2{font-weight:580;letter-spacing:-.045em;line-height:1.1}
h1{font-size:clamp(2.1rem,4vw,4rem)}
h2{font-size:clamp(1.75rem,3vw,2.65rem)}
section{padding:2.4rem 0;border-bottom:1px solid var(--rule)}
p,footer,.links{color:var(--soft);font-size:.94rem}
p{margin-top:.65rem}
.eyebrow{display:block;font:600 .76rem/1.5 ui-monospace,monospace;text-transform:uppercase;letter-spacing:.14em;color:var(--accent);margin-bottom:.6rem}
button,select{font:inherit;color:var(--ink);border:1px solid #516170;background:#17232c;border-radius:.5rem;min-height:44px;padding:.65rem .9rem;cursor:pointer}
select{max-width:100%;width:18rem}
button.primary{background:var(--accent);border-color:transparent;color:#241806;font-weight:600}
button.primary:hover{background:#ffce88}
.viewer{position:relative;isolation:isolate;overflow:hidden;border-radius:.75rem;background:#050607}
img,video{display:block;width:100%;height:auto}
video,.weather img{border-radius:.65rem;background:#050607}
.viewer img+img,.divider,.viewer input{position:absolute;inset:0}
.viewer .left{clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.divider{left:var(--split);width:2px;background:white;box-shadow:0 0 5px #0008}
.divider:before{content:"‹  ›";position:absolute;left:1px;top:50%;transform:translate(-50%,-50%);white-space:pre;text-align:center;width:2.9rem;line-height:2.9rem;border-radius:50%;background:#101c26dd;color:white;border:2px solid white;font-size:1.4rem}
.viewer input{cursor:ew-resize;width:100%;height:100%;margin:0;opacity:0}
.viewer:focus-within{outline:3px solid var(--accent);outline-offset:4px}
.tag{position:absolute;top:1rem;background:#081017df;padding:.3rem .65rem;border-radius:.35rem;font-size:.9rem}
.tag:first-of-type{left:1rem}.tag:last-of-type{right:1rem}
.scene{margin:1.6rem 0 .75rem}
.scene h3{font-size:1.2rem;font-weight:550}
.controls{display:flex;flex-wrap:wrap;gap:.45rem;align-items:center}
.drives,.weather{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.4rem 1rem;margin:1.4rem 0}
figcaption{margin-top:.6rem;font-weight:500}
.sheet{padding-top:1rem}
footer{padding-top:1.4rem;font-size:.8rem}
[hidden]{display:none!important}
@media(min-width:1150px){.weather{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:750px){
 header,nav,.row,.links,footer{gap:.8rem}
 section{padding:1.55rem 0}
 .controls{width:100%}select{flex:1;min-width:0}
 .drives,.weather{grid-template-columns:1fr}
 .tag{top:.45rem;font-size:.8rem}.tag:first-of-type{left:.5rem}.tag:last-of-type{right:.5rem}
}
"""

SCRIPT = """
const menu=document.querySelector('select'), scenes=[...document.querySelectorAll('article')];
function choose(i) {
  const index=(i+scenes.length)%scenes.length;
  menu.selectedIndex=index;
  scenes.forEach((item,n)=>item.hidden=n!==index);
  document.getElementById('current').textContent=menu.options[index].textContent;
}
menu.onchange=()=>choose(menu.selectedIndex);
document.getElementById('prev').onclick=()=>choose(menu.selectedIndex-1);
document.getElementById('next').onclick=()=>choose(menu.selectedIndex+1);
for(const input of document.querySelectorAll('input[type=range]')){
  function split(){
    input.parentElement.style.setProperty('--split',input.value+'%');
    input.setAttribute('aria-valuetext',input.value+' percent before, '+(100-input.value)+' percent after');
  }
  input.oninput=split;
  split();
}
choose(0);
const [before,after]=document.querySelectorAll('video'), pair=document.getElementById('pair');
let linked=false;
function stop(){
  if(!linked)return;
  linked=false;
  before.pause(); after.pause(); pair.textContent='Play together';
}
pair.onclick=async()=>{
  if(linked){stop();return;}
  linked=true;
  before.currentTime=after.currentTime=0;
  before.muted=true;
  pair.textContent='Pause both';
  try{await Promise.all([before.play(),after.play()]);}
  catch(error){stop();document.getElementById('status').textContent='Use the individual video controls or open either MP4.';}
};
for(const clip of [before,after]){
  clip.addEventListener('pause',stop);
  clip.addEventListener('ended',stop);
}
after.addEventListener('timeupdate',()=>{
  if(linked&&!before.seeking&&Math.abs(before.currentTime-after.currentTime)>.12)
    before.currentTime=after.currentTime;
});
"""


def gallery(folder, labels):
    files = [folder / f"{i:02d}-{name}.jpg" for i, name in enumerate(labels)]
    if sorted(folder.glob("[0-9][0-9]-*.jpg")) != files:
        raise ValueError(f"Expected {len(files)} native views in {folder.name}")
    for path in files:
        with Image.open(path, formats=["JPEG"]) as image:
            image.verify()
    return files


def report(before, after, weather, reuse_movies=False):
    before, after, weather = (path.resolve() for path in (before, after, weather))
    if len({before, after, weather}) != 3:
        raise ValueError("Use separate baseline, candidate and weather capture folders")
    old, new = gallery(before, VIEWS), gallery(after, VIEWS)
    conditions = gallery(weather, WEATHER)
    folder = after / "review"

    def url(path):
        return quote(os.path.relpath(path, folder))

    pairs, choices = [], []
    for i, (a, b, title) in enumerate(zip(old, new, VIEWS)):
        with Image.open(a) as left, Image.open(b) as right:
            if left.size != right.size:
                raise ValueError(f"Different native resolutions for {title}")
            width, height = left.size
        title = escape(title)
        choices.append(f"<option>{i+1:02d} · {title}</option>")
        pairs.append(f"""
<article aria-label="{title}" {"hidden" if i else ""}>
<div class="viewer" style="--split:50%">
<img src="{url(b)}" width="{width}" height="{height}" alt="{title}, after">
<img class="left" src="{url(a)}" width="{width}" height="{height}" alt="{title}, before">
<div class="divider" aria-hidden="true"></div>
<span class="tag">Before</span><span class="tag">After</span>
<input type="range" min="0" max="100" value="50" aria-label="Compare {title}" aria-describedby="hint">
</div>
<div class="row sheet"><div class="links"><a href="{url(a)}">Before JPG</a><a href="{url(b)}">After JPG</a></div>
<div class="links"><a href="comparison-1.jpg">Views 01–06</a><a href="comparison-2.jpg">Views 07–12</a></div></div>
</article>""")

    drives = []
    for name, root, poster in (("Before", before, old[9]), ("After", after, new[9])):
        path = root / "review/main-street-drive.mp4"
        if reuse_movies and (not path.is_file() or not path.stat().st_size):
            raise ValueError(f"Missing {name.lower()} movie")
        drives.append(f"""
<figure><video preload="none" playsinline controls poster="{url(poster)}" src="{url(path)}"
 aria-label="{name} drive"></video><figcaption><a href="{url(path)}">{name} · Open MP4</a></figcaption></figure>""")
    tiles = "".join(
        f'<figure><a href="{url(path)}"><img loading="lazy" src="{url(path)}" alt="Main Street in {escape(name.lower())}"></a>'
        f"<figcaption>{escape(name)}</figcaption></figure>"
        for name, path in zip(WEATHER, conditions)
    )
    review(before, after, images_only=reuse_movies, both_movies=True)
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; media-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'">
<title>Ann Arbor · Gaming Simulation</title><style>{STYLE}</style></head>
<body><header><b>SherpAI · Gaming Simulation</b><nav aria-label="Review sections">
<a href="#gallery">Compare</a><a href="#drive">Drive</a><a href="#weather">Weather</a></nav></header>
<main><section id="gallery"><div class="row"><div><span class="eyebrow">Ann Arbor, Michigan</span>
<h1>Street-level review</h1></div><div class="controls">
<button id="prev" aria-label="Previous view">←</button>
<select aria-label="Choose one of twelve views">{''.join(choices)}</select>
<button id="next" aria-label="Next view">→</button></div></div>
<div class="row scene"><h3 id="current" aria-live="polite">01 · Downtown driving</h3>
<p id="hint">Drag the divider or use the arrow keys to compare the original captures.</p></div>
{''.join(pairs)}</section>
<section id="drive"><div class="row"><div><span class="eyebrow">Golden hour</span>
<h2>Main Street drive</h2></div><button class="primary" id="pair">Play together</button></div>
<p id="status" role="status">Paired playback follows elapsed time with audio from the after recording. Traffic may differ between runs.</p>
<div class="drives">{''.join(drives)}</div></section>
<section id="weather"><span class="eyebrow">After · Main Street</span><h2>Weather and light</h2>
<p>Open a view at its original resolution.</p><div class="weather">{tiles}</div></section></main>
<footer><span>Local review only · Native Godot captures</span>
<span>Map data © OpenStreetMap contributors · ODbL 1.0 · www.openstreetmap.org/copyright</span>
<span>City of Ann Arbor · USGS · USDA NAIP · Campus photography by w_lemay, adapted under CC BY-SA 2.0</span>
</footer><script>{SCRIPT}</script></body></html>"""
    target = folder / "index.html"
    target.write_text(html, encoding="utf-8")
    print(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for handle in ("before", "after", "weather"):
        parser.add_argument(handle, type=Path)
    parser.add_argument(
        "--reuse-movies", action="store_true", help="Reuse both previously encoded MP4s"
    )
    report(**vars(parser.parse_args()))

# Munger Graduate Residences on Thompson Street

The prototype replaces the visual surfaces of **540 Thompson Street** in Ann Arbor Free Roam. It leaves the street, navigation, collision bodies, other buildings and installed city pack in place. It does not change the 60 Hz physics clock.

## Evidence and limits

* [Michigan Housing](https://housing.umich.edu/residence-hall/munger/) identifies the address. [U-M Architecture, Engineering and Construction](https://umaec.umich.edu/projects/completed-projects/munger-graduate-residencies/) locates the eight-story residence immediately south of the Thompson Street parking structure.
* [Hartman-Cox Architects](https://www.hartmancox.com/munger-graduate-residences-residential) describes seven residential floors and shared eighth-floor space. The [Thompson Street photograph](https://images.squarespace-cdn.com/content/v1/54734291e4b0a7be4111f6b8/1469029614269-UVP7FM5US2Q9WWBFVSJI/Munger-21.jpg?format=1500w) shows seven groups of three vertical window bays, two raised brick sections, pale courses, paired recessed glazing, framed brick panels, a shallow arched entrance and gold-colored door frames. The [corner photograph](https://images.squarespace-cdn.com/content/v1/54734291e4b0a7be4111f6b8/1469031582175-AEC30HNT1JKLAQBSORRQ/Munger-42.jpg?format=1000w) shows the dormers and light standing-seam roof. The [PCI construction study](https://www.pci.org/PCI_Docs/Publications/Ascent%20Magazine/2016/Ascent_Summer_2016.pdf#page=26) describes the mansard at the seventh floor. Both street photographs also show young planting, low ornamental railings and stone-capped brick piers. These references guided original geometry. No photographs or Street View content were imported into the game.
* [OpenStreetMap way 382245086](https://www.openstreetmap.org/way/382245086) in the local geographic snapshot gives seven building levels, a flat roof and the footprint. The installed geometry gives a roughly 80.74 m street frontage, 49.02 m depth, a roughly 4.1 m southern projection and roof elevation 47.80 in native scene coordinates. The entrance apron is near 24.26. These are local model coordinates. The original 23.54 m difference came from the game. An independent LiDAR sample below places the peripheral roof deck 1.44 m higher. The prototype distributes that correction evenly above the second-floor cornice, preserving the entry and sidewalk elevations.
* Inferred details include floor spacing, projection depths, exact stone, metal and wood finishes, roof pitch, colors, interior blinds and lighting, the entrance recess and inscription, door hardware, rear and side elevations and roof enclosure. The tree count, species, spacing, planted strips and corner railing extents are approximate. The prototype uses a small instanced group of linden models from the city pack. The interior visible through the doors is simulated. To refine these, obtain a current straight-on Thompson entrance photograph, oblique photographs from each end of the frontage and, if available, an architectural elevation with heights. Use photographs you own or have permission to share.

## Height check for this block

The [USGS Washtenaw point cloud](https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept.json) has “2016” in its name. [NOAA’s county acquisition dates](https://www.fisheries.noaa.gov/inport/item/55315) place Washtenaw in April 2017. Fourteen overlapping octree nodes total 3,825,385 bytes. The ground reference is the median of 493 ground-classified points in a 16 m wide strip 1–10 m outside the entrance. Its elevation in the source is 264.076 m. The game uses only differences from this local reference.

| Roof region on this footprint | First returns | Median above entrance | 5th–95th percentile | Modeled height |
| --- | ---: | ---: | ---: | ---: |
| Thompson deck, 1.5–5 m inside the wall | 1,560 | 24.98 m | 24.91–25.42 m | 24.98 m |
| Setback roof, 17–30 m inside | 2,797 | 34.53 m | 34.44–34.92 m | 34.55 m |
| High central strip, 14–33 m inside | 885 | 35.63 m | 35.51–36.46 m | 35.65 m |

These ranges describe variation within each sample. The roof transitions, materials and narrower sections are inferred. The data do not establish the certified architectural height or show later renovations.

<details>
<summary>Reproduce the Munger measurements outside the game</summary>

Use Python with NumPy, pyproj, laspy and lazrs. The 14 selected nodes are cached with the private measurements on this Mac. A fresh installation downloads only missing nodes. Coordinates use the installed city’s EPSG:32617 origin. The along-wall coordinate `u` runs north and `d` measures inward from the center of the Thompson frontage.

```python
from pathlib import Path
from urllib.request import urlopen
import laspy, numpy as np
from pyproj import Transformer

base = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_MI_31Co_Washtenaw_2016_LAS_2019/ept-data/"
keys = """0-0-0-0 1-1-1-0 2-2-2-1 3-5-4-3 4-10-8-7 5-20-17-15 6-41-34-31
7-82-68-62 7-82-69-62 8-165-137-125 8-165-138-125 9-330-275-251 9-330-276-251 9-330-277-251"""
project = Transformer.from_crs(3857, 32617, always_xy=True)
points = []
for key in keys.split():
    node = Path.home() / "Library/Application Support/SherpAI/Gaming Simulation/profiles/munger/3dep" / (key + ".laz")
    if not node.exists():
        node.parent.mkdir(exist_ok=True)
        with urlopen(base + node.name, timeout=15) as response:
            raw = response.read(350001)
        assert len(raw) <= 350000
        node.write_bytes(raw)
    cloud = laspy.read(node, laz_backend=laspy.LazBackend.Lazrs)
    east, north = project.transform(cloud.x, cloud.y)
    x, y = east-273814.374241995+45.605, north-4684286.78349466+361.828
    u, d = .014554*x+.999894*y, -.999894*x+.014554*y
    valid = ~np.asarray(cloud.withheld, bool) & ~np.isin(cloud.classification, [7,18])
    pts = np.array([u,d,cloud.z,cloud.classification,cloud.return_number])
    points.append(pts[:,valid & (abs(u)<38) & (d>-10) & (d<33)])
u,d,z,c,r = np.hstack(points)
ground = z[(c==2) & (abs(u)<8) & (d < -1)]
print("ground", len(ground), np.median(ground))
for region in [(abs(u)<37)&(d>1.5)&(d<5), (abs(u)>6)&(abs(u)<24)&(d>17)&(d<30),
               (abs(u)<4)&(d>14)&(d<33)]:
    height = z[region & (r==1)] - np.median(ground)
    print(len(height), np.percentile(height, [5,50,95]).round(2))
```

</details>

## Prepare and check locally

From the Gaming Simulation directory, use the locally installed engine and the downloaded profile. The bake reads the mounted city, reuses its brick, stone and room textures and a linden model, and writes a single compressed scene outside Git. It checks the installed pack identifier before removing 24 façade and 11 roof triangles from copies of the original index buffers. The runtime preserves the other triangles and their existing materials.

```sh
data="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
export SHERPAI_GAME_DATA="$data/profiles/downloaded"
engine="$data/tools/Godot.app/Contents/MacOS/Godot"
/usr/bin/sandbox-exec -f tests/offline.sb "$engine" --headless --audio-driver Dummy --path native --script "$PWD/worldbuild/munger_front.gd"
/usr/bin/sandbox-exec -f tests/offline.sb "$engine" --headless --audio-driver Dummy --path native --script "$PWD/tests/munger_block.gd"
```

The optional scene lives in `$SHERPAI_GAME_DATA/prototypes/munger-v1.scn`. Launch with the Godot user argument `--original-munger` for the original building. A missing prototype or mismatched pack also leaves the original in place. Headless scene export does not preserve the instance buffer on this Mac, so the scene stores all eight tree placements and tints separately. Setup uploads them once to the shared linden mesh. The patch follows the near and far versions of chunk `-1_-3` and hides when it leaves the streaming window. The headless test checks those transitions and the collision tree, shared mesh and material identities. Use the separate Metal comparisons to judge appearance and performance.

## Choosing building data for the route

Use the existing offline pipeline. Start with the actual footprint and parts for each parcel. Prefer surveyed or licensed point-cloud roof heights relative to local ground, then corroborate the roofline, window spacing, entry level and exterior materials against architectural evidence. Record missing data per building. Reuse component meshes only where the façade actually repeats. Bake the results into local chunks. No other block is included in this prototype.

| Question | Google Photorealistic 3D Tiles | Local OSM and architectural evidence |
| --- | --- | --- |
| Coverage and fidelity | [Google’s coverage map](https://developers.google.com/maps/documentation/javascript/3d/coverage) distinguishes worldwide terrain from the more limited 3D surface layer. The interactive layer failed to load here, so coverage and door-level detail on Thompson remain unverified. | Munger has a mapped footprint. [OSM building tags](https://wiki.openstreetmap.org/wiki/Simple_3D_buildings) can include heights, levels, materials and roof shapes. Completeness varies. The architectural evidence above resolves the mismatch between a flat roof tag and the visible mansard. |
| Cost | [Global list pricing](https://developers.google.com/maps/billing-and-pricing/pricing) includes 1,000 monthly root requests, then USD 6 per 1,000 through 100,000. [Subsequent renderer requests](https://developers.google.com/maps/documentation/tile/usage-and-billing) are uncharged within a session of roughly three hours. | No per-play fee for the local extract. Survey, licensing, modeling, verification, baking and storage are the main costs. |
| Rights and operation | [Standard Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies) require attribution and prohibit offline use, unauthorized caching and extraction. No Google tiles were acquired or converted. | Retain [OpenStreetMap attribution and ODbL obligations](https://www.openstreetmap.org/copyright), including applicable share-alike terms for publicly used derivative databases. Check each added GIS or photo source independently. |
| Engine support | A [compatible renderer with attribution](https://developers.google.com/maps/documentation/tile/3d-tiles) is required. [Battle Road’s Godot plugin](https://github.com/Battle-Road-Labs/3D-Tiles-For-Godot) lists Apple Silicon development support. It was not installed or benchmarked with this Godot build. | Godot loads the prepared scene on Metal with the local pack. Geometry and materials can be matched per building and independently culled or instanced. |

See the [benchmark instructions](munger-benchmark.md) for the matched views and timing method.

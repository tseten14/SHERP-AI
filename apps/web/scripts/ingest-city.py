"""Build the Ann Arbor object archive and optionally refresh its PostGIS source."""

import argparse
import csv
import gzip
import shutil
import hashlib
import json
import math
import sqlite3
import io
import zipfile
from datetime import date
from shapely import STRtree, make_valid, union_all, prepare, intersects_xy
from shapely.geometry import shape, mapping, MultiPolygon
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import os
import osmium

BOUNDS = (-83.835, 42.205, -83.645, 42.345)
CENTER_LAT = math.radians(42.28)
METRES_X = 111195 * math.cos(CENTER_LAT)
METRES_Y = 111195
TRAFFIC = {
    "stop",
    "give_way",
    "traffic_signals",
    "crossing",
    "speed_camera",
    "mini_roundabout",
}
TRANSIT = {
    "parking",
    "parking_entrance",
    "bicycle_parking",
    "charging_station",
    "taxi",
    "bus_station",
}
FURNITURE = {
    "bench",
    "waste_basket",
    "fire_hydrant",
    "post_box",
    "drinking_water",
    "bollard",
    "street_lamp",
}
WALK = {"footway", "path", "pedestrian", "cycleway", "steps", "bridleway"}
DRIVE = {
    "motorway",
    "trunk",
    "primary",
    "secondary",
    "tertiary",
    "unclassified",
    "residential",
    "living_street",
    "service",
    "motorway_link",
    "trunk_link",
    "primary_link",
    "secondary_link",
    "tertiary_link",
    "road",
    "track",
}
TAGS = {
    "name",
    "brand",
    "height",
    "building",
    "building:levels",
    "building:min_level",
    "min_height",
    "addr:housenumber",
    "addr:street",
    "addr:city",
    "website",
    "contact:website",
    "phone",
    "contact:phone",
    "opening_hours",
    "species",
    "species:en",
    "genus",
    "diameter",
    "circumference",
    "maxspeed",
    "oneway",
    "lanes",
    "width",
    "sidewalk",
    "cycleway",
    "surface",
    "crossing",
    "crossing:markings",
    "direction",
    "traffic_sign",
    "traffic_signals:direction",
    "traffic_calming",
    "access",
    "vehicle",
    "motor_vehicle",
    "junction",
    "layer",
    "bridge",
    "tunnel",
    "building:part",
    "building:use",
    "operator",
}


def local(p):
    return BOUNDS[0] <= p[0] <= BOUNDS[2] and BOUNDS[1] <= p[1] <= BOUNDS[3]


def classify(tags, kind):
    highway = tags.get("highway", "")
    natural = tags.get("natural", "")
    leisure = tags.get("leisure", "")
    landuse = tags.get("landuse", "")
    amenity = tags.get("amenity", "")
    if highway in TRAFFIC:
        return "traffic", highway
    if kind == "Point" and tags.get("traffic_sign"):
        code = tags["traffic_sign"].lower()
        return "traffic", ("stop" if code in {"stop", "us:r1-1"} else "traffic_sign")
    if kind == "Point" and tags.get("traffic_calming"):
        return "traffic", tags["traffic_calming"]
    if natural in {"tree", "tree_row", "wood", "scrub"} or landuse == "forest":
        return "greenery", natural or landuse
    if (
        highway in {"bus_stop", "platform"}
        or tags.get("public_transport")
        or amenity in TRANSIT
    ):
        return "transit", highway or amenity or tags["public_transport"]
    furniture = next(
        (
            v
            for v in (highway, amenity, tags.get("emergency"), tags.get("barrier"))
            if v in FURNITURE
        ),
        None,
    )
    if furniture:
        return "furniture", furniture
    if highway in DRIVE:
        return "ground", highway
    if highway in WALK:
        return "ground", tags.get("footway") or highway
    if tags.get("railway") and kind != "Point":
        return "ground", "railway"
    if (
        leisure in {"park", "garden", "playground", "nature_reserve", "pitch"}
        or natural == "water"
        or landuse in {"grass", "meadow", "recreation_ground", "cemetery"}
    ):
        return "ground", leisure or natural or landuse
    for key in ("shop", "office", "tourism", "healthcare", "craft", "amenity"):
        value = tags.get(key)
        if value and value not in {"no", "yes", "vacant", "bicycle_repair_station"}:
            return (
                "ground" if value in {"university", "college", "school"} else "places"
            ), value
    return None


def extra_category(tags, kind):
    # Checked after existing categories to retain canonical identities on refresh.
    for key, group in (("power", "utilities"), ("barrier", "barriers"),
                       ("waterway", "waterways"), ("leisure", "recreation"),
                       ("sport", "recreation"), ("historic", "heritage"),
                       ("man_made", "utilities"), ("landuse", "landuse")):
        value = tags.get(key)
        if value and value not in {"no", "abandoned", "construction"}:
            return group, value
    if kind == "Point":
        if tags.get("entrance") and tags.get("entrance") != "no":
            return "addresses", "entrance"
        if tags.get("addr:housenumber"):
            return "addresses", "address"
        if tags.get("emergency"):
            return "furniture", tags["emergency"]
        if tags.get("highway") in {"elevator", "turning_circle", "trailhead"}:
            return "recreation", tags["highway"]
    return None


def polygonal(geom):
    if geom.geom_type in {"MultiPolygon", "Polygon"}:
        return geom
    return MultiPolygon([part for part in getattr(geom, "geoms", [])
                         if part.geom_type == "Polygon" and not part.is_empty])


def resolve_buildings(objects):
    """Remove overlapping ground-level part volumes from the outline mesh only."""
    buildings = [f for f in objects if f["properties"]["class"] == "buildings"]
    parts = []
    shells = []
    for f in buildings:
        p = f["properties"]
        if json.loads(p["tags"]).get("building:part") not in {None, "no"}:
            if p["base_m"] == 0:
                parts.append(make_valid(shape(f["geometry"])))
        else:
            shells.append(f)
    index = STRtree(parts)
    for f in shells:
        if f["properties"].get("outline_only"):
            continue
        footprint = make_valid(shape(f["geometry"]))
        overlaps = [parts[i] for i in index.query(footprint)
                    if footprint.covers(parts[i])]
        if overlaps:
            remainder = polygonal(footprint.difference(union_all(overlaps)))
            f["properties"]["outline_only"] = remainder.is_empty
            if not remainder.is_empty:
                f["geometry"] = mapping(remainder)
    return objects


def overture_places(data, boundary):
    for row in data["places"]:
        x, y = row["coordinates"]
        if not intersects_xy(boundary, x, y) or row.get("operating_status") == "permanently_closed":
            continue
        sources = row.get("sources") or []
        if not sources or any(source.get("license") not in {"CDLA-Permissive-2.0", "CC0-1.0", "Apache-2.0"}
                              for source in sources):
            continue
        kind = (row.get("taxonomy") or {}).get("primary") or row.get("basic_category") or "place"
        tags = {"name": (row.get("names") or {}).get("primary") or "", "release": data["release"],
                "operating_status": row.get("operating_status"), "version": row["version"],
                "address": (row.get("addresses") or [{}])[0].get("freeform"),
                "website": (row.get("websites") or [None])[0]}
        result = feature("overture", row["id"], ("places", kind), "Point", [x, y],
                         {k: v for k,v in tags.items() if v is not None}, {"confidence": row["confidence"]})
        refs = json.loads(result["properties"]["source_refs"])
        refs[0].update(release=data["release"], confidence=row["confidence"])
        refs.extend({"source": src["dataset"], "source_id": src.get("record_id") or row["id"],
                     "version": src.get("version"), "license": src["license"]}
                    for src in sources)
        result["properties"]["source_refs"] = json.dumps(refs, separators=(",", ":"))
        yield result


def flood_zones(path, boundary):
    for record in json.loads(path.read_text())["features"]:
        props = record["properties"]
        geom = polygonal(make_valid(shape(record["geometry"])).intersection(boundary))
        if geom.is_empty:
            continue
        ident = props["GlobalID"] or (props["DFIRM_ID"] + "/" + props["FLD_AR_ID"])
        yield feature("fema_nfhl", ident, ("flood", "flood_zone"), geom.geom_type,
                      mapping(geom)["coordinates"], {"name": "Flood zone " + props["FLD_ZONE"],
                      "zone": props["FLD_ZONE"], "subtype": props.get("ZONE_SUBTY"),
                      "source_citation": props["SOURCE_CIT"], "version": props["VERSION_ID"]})


def epa_facilities(path, boundary):
    with zipfile.ZipFile(path) as archive:
        with archive.open("MI_FACILITY_FILE.CSV") as raw:
            for row in csv.DictReader(io.TextIOWrapper(raw, encoding="latin-1")):
                try:
                    x, y = float(row["LONGITUDE83"]), float(row["LATITUDE83"])
                except ValueError:
                    continue
                if not local((x, y)) or not intersects_xy(boundary, x, y):
                    continue
                fields = {"name": "PRIMARY_NAME", "address": "LOCATION_ADDRESS",
                          "location_method": "COLLECT_DESC", "accuracy_m": "ACCURACY_VALUE",
                          "updated": "UPDATE_DATE", "reference_point": "REF_POINT_DESC",
                          "datum": "HDATUM_DESC", "programs": "PGM_SYS_ACRNMS"}
                yield feature("epa_frs", row["REGISTRY_ID"], ("facilities", "registered_facility"),
                              "Point", [x, y], {k: row[v] for k, v in fields.items() if row[v]})


def metre_value(value):
    if not value:
        return None
    try:
        if "'" in value:
            ft, _, inch = value.partition("'")
            return float(ft) * 0.3048 + float(inch.strip('" ') or 0) * 0.0254
        return float(value.strip().removesuffix("m").strip())
    except ValueError:
        return None


def building_height(tags, ring):
    height = metre_value(tags.get("height"))
    if height is not None and height > 0:
        return min(height, 300), "OSM height"
    levels = metre_value(tags.get("building:levels"))
    if levels is not None and levels > 0:
        return min(levels * 3.2, 300), "Estimated from OSM levels"
    x, y = ring[0]
    area = (
        abs(
            sum(
                (a[0] - x) * (b[1] - y) - (b[0] - x) * (a[1] - y)
                for a, b in zip(ring, ring[1:])
            )
        )
        * 0.5
        * METRES_X
        * METRES_Y
    )
    return round(
        max(3.5, min(13, 3 + math.sqrt(area) / 9)), 1
    ), "Estimated from footprint area"


def feature(source, ident, category, kind, coordinates, tags, extra=None):
    group, subclass = category
    props = {
        "id": f"{source}/{ident}",
        "source": source,
        "source_id": ident,
        "class": group,
        "subclass": subclass,
        "name": tags.get("name", ""),
        "brand": tags.get("brand", ""),
        "verified": False,
        "tags": json.dumps(tags, ensure_ascii=False, separators=(",", ":")),
        "source_refs": json.dumps(
            [{"source": source, "source_id": ident}], separators=(",", ":")
        ),
    }
    if extra:
        props.update(extra)
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": kind, "coordinates": coordinates},
    }


class Extract(osmium.SimpleHandler):
    def __init__(self, boundary):
        super().__init__()
        self.objects = []
        self.boundary = boundary
        self.restrictions = []
        self.relation_outlines = {}
        self.assembled = set()

    def node(self, item):
        if not item.tags or not item.location.valid():
            return
        point = round(item.location.lon, 7), round(item.location.lat, 7)
        if not local(point):
            return
        category = classify(item.tags, "Point")
        if not category and intersects_xy(self.boundary, *point):
            category = extra_category(item.tags, "Point")
        if category:
            self.objects.append(
                feature(
                    "osm",
                    f"node/{item.id}",
                    category,
                    "Point",
                    point,
                    {k: v for k, v in item.tags if k in TAGS},
                )
            )

    def way(self, item):
        tags = item.tags
        building = tags.get("building") not in {None, "no"} or tags.get(
            "building:part"
        ) not in {None, "no"}
        category = classify(tags, "LineString")
        extra = None if category or building else extra_category(tags, "LineString")
        if not building and not category and not extra:
            return
        points = [
            (round(n.lon, 7), round(n.lat, 7)) for n in item.nodes if n.location.valid()
        ]
        if len(points) < 2 or not any(local(p) for p in points):
            return
        polygon = (
            len(points) >= 4
            and points[0] == points[-1]
            and (
                building
                or (
                    not tags.get("highway")
                    and not tags.get("railway")
                    and not tags.get("barrier")
                    and tags.get("power") not in {"line", "minor_line", "cable"}
                    and tags.get("waterway") not in {"river", "stream", "ditch", "drain"}
                    and tags.get("natural") != "tree_row"
                )
                or tags.get("area") == "yes"
            )
        )
        kept = {k: v for k, v in tags if k in TAGS}
        oid = f"way/{item.id}"
        if building and polygon:
            height, basis = building_height(tags, points)
            base = metre_value(tags.get("min_height"))
            if base is None:
                base = (metre_value(tags.get("building:min_level")) or 0) * 3.2
            self.objects.append(
                feature(
                    "osm",
                    oid,
                    ("buildings", tags.get("building") or "building_part"),
                    "Polygon",
                    [points],
                    kept,
                    {
                        "height_m": height,
                        "base_m": max(0, min(base, height)),
                        "height_basis": basis,
                    },
                )
            )
        if extra:
            geom = make_valid(shape({"type": "Polygon" if polygon else "LineString",
                                     "coordinates": [points] if polygon else points}))
            clipped = geom.intersection(self.boundary)
            if not clipped.is_empty and clipped.geom_type in (
                    ("Polygon", "MultiPolygon") if polygon else ("LineString", "MultiLineString")):
                self.objects.append(feature("osm", oid, extra, clipped.geom_type,
                                            mapping(clipped)["coordinates"], kept))
            return
        if not category:
            return
        if category[0] in {"places", "traffic", "furniture"} or (
            category[0] == "transit" and not polygon
        ):
            # Keep polygon geometry for rendering/inspection. Add a separate POI for the same OSM way.
            at = [sum(p[i] for p in points) / len(points) for i in (0, 1)]
            self.objects.append(
                feature(
                    "osm",
                    oid if not building else oid + "/poi",
                    category,
                    "Point",
                    at,
                    kept,
                )
            )
            return
        props = {}
        if tags.get("highway") in DRIVE and not polygon:
            props["drive"] = tags.get("access") not in {"private", "no"} and tags.get(
                "motor_vehicle"
            ) not in {"private", "no"}
            try:
                props["lanes"] = int(tags.get("lanes", "0"))
                props["oneway"] = tags.get("oneway", "")
            except ValueError:
                pass
        self.objects.append(
            feature(
                "osm",
                oid if not building else oid + "/use",
                category,
                "Polygon" if polygon else "LineString",
                [points] if polygon else points,
                kept,
                props,
            )
        )

    def area(self, area):
        if area.from_way() or not (area.tags.get("building") or area.tags.get("building:part")):
            return
        outer = next(iter(area.outer_rings()), None)
        if outer is None or not local((outer[0].lon, outer[0].lat)):
            return
        geom = json.loads(osmium.geom.GeoJSONFactory().create_multipolygon(area))
        height, basis = building_height(dict(area.tags), geom["coordinates"][0][0])
        tags = {k: v for k, v in area.tags if k in TAGS}
        base = metre_value(tags.get("min_height"))
        if base is None:
            base = (metre_value(tags.get("building:min_level")) or 0) * 3.2
        ident = area.orig_id()
        self.objects.append(feature("osm", f"relation/{ident}", ("buildings", tags.get("building") or "building_part"),
                                    geom["type"], geom["coordinates"], tags,
                                    {"height_m": height, "base_m": max(0, min(base, height)), "height_basis": basis}))
        self.assembled.add(ident)

    def relation(self, item):
        if item.tags.get("type") == "multipolygon" and item.tags.get("building"):
            self.relation_outlines[item.id] = [f"osm/way/{m.ref}" for m in item.members if m.type == "w" and m.role == "outer"]

        if item.tags.get("type") == "restriction":
            # Routing engine enforces restrictions on planned routes; retain member IDs for free driving.
            members = [(m.type, m.ref, m.role) for m in item.members]
            self.restrictions.append(
                (item.id, item.tags.get("restriction", ""), members)
            )


def trees(path):
    for record in json.loads(path.read_text())["features"]:
        if not record.get("geometry"):
            continue
        coords = record["geometry"]["coordinates"]
        if record["geometry"]["type"] != "Point" or not local(coords):
            continue
        original = record["properties"]
        props = {k.lower(): v for k, v in original.items() if v is not None}
        ident = next(
            (
                props[k]
                for k in ("treeid", "tree_id", "objectid", "globalid", "fid")
                if k in props
            ),
            record.get("id"),
        )
        if ident is None:
            continue
        tags = {}
        for key, aliases in {
            "name": ("common_nam", "common_name", "commonname", "species", "spp"),
            "species": ("scientific", "scientific_name", "botanical", "genus_spec"),
            "height_ft": ("height",),
            "diameter": ("dbh", "diameter", "diameter_inches"),
        }.items():
            for alias in aliases:
                if alias in props:
                    tags[key] = str(props[alias])
                    break
        yield feature(
            "ann_arbor_trees",
            str(ident),
            ("greenery", "tree"),
            "Point",
            [round(coords[0], 7), round(coords[1], 7)],
            tags,
        )


def park_amenities(path):
    categories = {
        "Bench": ("furniture", "bench"),
        "Team Bench": ("furniture", "bench"),
        "Trash Can": ("furniture", "waste_basket"),
        "Picnic Table": ("furniture", "picnic_table"),
        "Drinking Fountain": ("furniture", "drinking_water"),
        "Bike Rack": ("transit", "bicycle_parking"),
        "Parking Lot": ("transit", "parking"),
    }
    for record in json.loads(path.read_text())["features"]:
        geometry, props = record["geometry"], record["properties"]
        if geometry["type"] != "Point" or not local(geometry["coordinates"]):
            continue
        kind = props["FeatureTyp"]
        group = categories.get(kind, ("places", kind.lower().replace(" ", "_")))
        yield feature(
            "ann_arbor_parks",
            str(props["OBJECTID"]),
            group,
            "Point",
            geometry["coordinates"],
            {"park": props["ParkName"], "name": props["ParkName"] + " · " + kind},
        )


def deduplicate(features):
    bins = {}
    output = []
    for item in features:
        p = item["properties"]
        if item["geometry"]["type"] != "Point":
            output.append(item)
            continue
        lon, lat = item["geometry"]["coordinates"]
        x, y = lon * METRES_X, lat * METRES_Y
        i, j = math.floor(x / 5), math.floor(y / 5)
        key = (p["class"], p["subclass"])
        # Merge nearby reports across sources while preserving distinct neighbors in one inventory.
        candidates = [
            (math.hypot(x - a, y - b), other)
            for di in (-1, 0, 1)
            for dj in (-1, 0, 1)
            for a, b, other in bins.get((*key, i + di, j + dj), [])
            if other["source"] != p["source"]
            and (p["class"] != "places" or (p["name"] and p["name"].casefold() == other["name"].casefold()))
            and all(ref["source"] != p["source"] for ref in json.loads(other["source_refs"]))
        ]
        gap, same = min(candidates, default=(math.inf, None), key=lambda o: o[0])
        if gap <= 5:
            refs = json.loads(same["source_refs"])
            refs.extend(json.loads(p["source_refs"]))
            same["source_refs"] = json.dumps(refs, separators=(",", ":"))
        else:
            output.append(item)
            bins.setdefault((*key, i, j), []).append((x, y, p))
    return output


def bbox(geometry):
    coords = geometry["coordinates"]
    if geometry["type"] == "Point":
        x, y = coords
        return x, y, x, y
    if geometry["type"] == "Polygon":
        coords = coords[0]
    if geometry["type"].startswith("Multi"):
        return shape(geometry).bounds
    xs, ys = zip(*coords)
    return min(xs), min(ys), max(xs), max(ys)


def archive(path, features, manifest):
    with sqlite3.connect(path) as db:
        db.executescript("""
            CREATE TABLE objects (id TEXT PRIMARY KEY, class TEXT, subclass TEXT, name TEXT,
              searchable TEXT, feature TEXT NOT NULL, drive INTEGER);
            CREATE VIRTUAL TABLE object_bounds USING rtree(id, minx, maxx, miny, maxy);
            CREATE INDEX object_category ON objects(class, subclass);
            CREATE TABLE city_metadata (manifest TEXT);
        """)
        for item in features:
            p = item["properties"]
            if p["class"] == "buildings":
                continue
            relevant = p.get("drive", False) or p["class"] == "traffic"
            x, y, a, b = bbox(item["geometry"])
            search = (
                item
                if relevant
                else {
                    "type": "Feature",
                    "geometry": {
                        "type": "Point",
                        "coordinates": [(x + a) / 2, (y + b) / 2],
                    },
                    "properties": {
                        k: p[k] for k in ("id", "class", "subclass", "name", "source")
                    },
                }
            )
            row = db.execute(
                "INSERT INTO objects VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    p["id"],
                    p["class"],
                    p["subclass"],
                    p["name"],
                    " ".join(
                        (p["name"], p["brand"], p["subclass"].replace("_", " "))
                    ).lower(),
                    json.dumps(search, ensure_ascii=False, separators=(",", ":")),
                    int(p.get("drive", False)),
                ),
            )
            if relevant:
                db.execute(
                    "INSERT INTO object_bounds VALUES(?, ?, ?, ?, ?)",
                    (row.lastrowid, x, a, y, b),
                )
        db.execute("INSERT INTO city_metadata VALUES (?)", (json.dumps(manifest),))
        db.commit()


def postgis(features, manifest, database):
    schema = Path(__file__).resolve().parents[1] / "map-data" / "schema.sql"
    with tempfile.NamedTemporaryFile(mode="w+", newline="") as data:
        writer = csv.writer(data)
        for item in features:
            p = item["properties"]
            writer.writerow(
                [
                    p[k]
                    for k in (
                        "id",
                        "source",
                        "source_id",
                        "class",
                        "subclass",
                        "name",
                        "brand",
                        "tags",
                        "source_refs",
                    )
                ]
                + [json.dumps(item["geometry"]), json.dumps(p)]
            )
        data.flush()
        with tempfile.NamedTemporaryFile(mode="w") as script:
            literal = json.dumps(manifest).replace("'", "''")
            script.write(f"""BEGIN;
CREATE TEMP TABLE ingest_map_objects (id text, source text, source_id text, class text, subclass text,
  name text, brand text, tags jsonb, source_refs jsonb, geom_json jsonb, properties jsonb);
\\copy ingest_map_objects FROM '{data.name}' WITH (FORMAT csv)
DELETE FROM map_objects WHERE source IN ('osm','ann_arbor_trees','ann_arbor_parks')
  OR (source='overture' AND {str('overture' in manifest['sources']).upper()})
  OR (source='fema_nfhl' AND {str('fema_nfhl' in manifest['sources']).upper()})
  OR (source='epa_frs' AND {str('epa_frs' in manifest['sources']).upper()})
  OR (source='mapillary' AND {str('mapillary' in manifest['sources']).upper()});
INSERT INTO map_objects(id,source,source_id,class,subclass,name,brand,tags,source_refs,geom,properties,confidence)
SELECT id,source,source_id,class,subclass,COALESCE(name,''),COALESCE(brand,''),tags,source_refs,
  ST_SetSRID(ST_GeomFromGeoJSON(geom_json),4326),properties,(properties->>'confidence')::real FROM ingest_map_objects;
INSERT INTO map_catalog(id,manifest) VALUES (1,'{literal}'::jsonb)
ON CONFLICT(id) DO UPDATE SET manifest=excluded.manifest;
COMMIT;
ANALYZE map_objects;
""")
            script.flush()
            result = subprocess.run(
                [
                    "psql",
                    "--dbname",
                    database,
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-f",
                    str(schema),
                    "-f",
                    script.name,
                ]
            )
            if result.returncode:
                raise RuntimeError("PostGIS city import failed")


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument("osm", type=Path)
    parser.add_argument("--boundary", required=True, type=Path)
    parser.add_argument("--epa", type=Path)
    parser.add_argument("--overture", type=Path)
    parser.add_argument("--flood", type=Path)
    parser.add_argument("--trees", type=Path)
    parser.add_argument("--parks", type=Path)
    parser.add_argument("--mapillary", action="store_true")
    parser.add_argument(
        "--out", type=Path, default=Path("apps/web/map-data/ann-arbor.mbtiles")
    )
    parser.add_argument("--database", default=os.environ.get("MAP_DATABASE_URL"))
    parser.add_argument("--database-only", action="store_true")
    args = parser.parse_args()
    boundary = union_all([shape(f["geometry"]) for f in json.loads(args.boundary.read_text())["features"]])
    if boundary.is_empty or not intersects_xy(boundary, -83.743, 42.28):
        parser.error("Expected an Ann Arbor municipal boundary in WGS84")
    prepare(boundary)
    extract = Extract(boundary)
    extract.apply_file(str(args.osm), locations=True, idx="flex_mem")
    from mapillary_features import download

    image_features = download(BOUNDS, feature) if args.mapillary else []
    outlines = {way for rel in extract.assembled for way in extract.relation_outlines.get(rel, [])}
    for f in extract.objects:
        if f["properties"]["class"] == "buildings" and f["properties"]["id"] in outlines:
            f["properties"]["outline_only"] = True
    resolve_buildings(extract.objects)
    overture = json.loads(args.overture.read_text()) if args.overture else None
    items = deduplicate(
        [
            *(trees(args.trees) if args.trees else []),
            *(park_amenities(args.parks) if args.parks else []),
            *extract.objects,
            *image_features,
            *(overture_places(overture, boundary) if overture else []),
            *(flood_zones(args.flood, boundary) if args.flood else []),
            *(epa_facilities(args.epa, boundary) if args.epa else []),
        ]
    )
    counts = dict(Counter(item["properties"]["class"] for item in items))
    source_ids = {
        f["properties"]["source_id"] for f in items if f["properties"].get("drive")
    }
    restrictions = [
        r
        for r in extract.restrictions
        if any(kind == "w" and f"way/{ident}" in source_ids for kind, ident, _ in r[2])
    ]
    with args.osm.open("rb") as upstream:
        checksum = hashlib.file_digest(upstream, "sha256").hexdigest()
    osm_meta = osmium.io.Reader(str(args.osm))
    timestamp = osm_meta.header().get("osmosis_replication_timestamp")
    osm_meta.close()
    manifest = {
        "counts": counts,
        "osm_sha256": checksum,
        "overture_release": overture["release"] if overture else None,
        "built_on": date.today().isoformat(),
        "input_sha256": {p: hashlib.sha256(path.read_bytes()).hexdigest() for p, path in
                         (("boundary", args.boundary), ("epa_frs", args.epa), ("fema_nfhl", args.flood), ("overture", args.overture)) if path},
        "subclass_counts": dict(sorted(Counter((f["properties"]["class"] + "/" + f["properties"]["subclass"]) for f in items).items())),
        "osm_timestamp": timestamp,
        "bounds": BOUNDS,
        "sources": sorted({f["properties"]["source"] for f in items}),
        "restrictions": restrictions,
    }
    if args.database_only:
        if not args.database:
            parser.error("--database-only needs a database")
        postgis(items, manifest, args.database)
        return
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        geojson = Path(tmp) / "objects.geojson"
        geojson.write_text(
            json.dumps(
                {"type": "FeatureCollection", "features": items}, ensure_ascii=False
            )
        )
        mbtiles = Path(tmp) / "city.mbtiles"
        tile_options = [
            "-nln",
            "objects",
            "-dsco",
            "FORMAT=MBTILES",
            "-dsco",
            "MAX_SIZE=1000000",
            "-dsco",
            "SIMPLIFICATION=1",
        ]
        subprocess.run(
            [
                "ogr2ogr",
                "-f",
                "MVT",
                str(mbtiles),
                str(geojson),
                *tile_options,
                "-dsco",
                "MINZOOM=15",
                "-dsco",
                "MAXZOOM=16",
            ],
            check=True,
        )
        bins = {}
        for item in items:
            if item["geometry"]["type"] != "Point":
                continue
            x, y = item["geometry"]["coordinates"]
            key = (
                item["properties"]["class"],
                math.floor(x / 0.004),
                math.floor(y / 0.004),
            )
            aggregate = bins.setdefault(key, [0, 0, 0])
            aggregate[0] += x
            aggregate[1] += y
            aggregate[2] += 1
        clusters = []
        for (category, x, y), (lon, lat, count) in bins.items():
            cluster = feature(
                "aggregate",
                f"{category}/{x}/{y}",
                (category, "cluster"),
                "Point",
                [lon / count, lat / count],
                {},
                {"point_count": count},
            )
            clusters.append(cluster)
        lower = Path(tmp) / "low.mbtiles"
        geojson.write_text(
            json.dumps({"type": "FeatureCollection", "features": clusters + [f for f in items if f["properties"]["class"] == "buildings" and not f["properties"].get("outline_only")]})
        )
        subprocess.run(
            [
                "ogr2ogr",
                "-f",
                "MVT",
                str(lower),
                str(geojson),
                *tile_options,
                "-dsco",
                "MINZOOM=13",
                "-dsco",
                "MAXZOOM=14",
            ],
            check=True,
        )
        with sqlite3.connect(mbtiles) as conn:
            conn.execute("ATTACH DATABASE ? AS low", (str(lower),))
            conn.execute("INSERT INTO tiles SELECT * FROM low.tiles")
            conn.execute("UPDATE metadata SET value='13' WHERE name='minzoom'")
        archive(mbtiles, items, manifest)
        incomplete = args.out.with_suffix(".new")
        shutil.copyfile(mbtiles, incomplete)
        incomplete.replace(args.out)
        compressed = args.out.with_suffix(".mbtiles.gz")
        with (
            args.out.open("rb") as source,
            compressed.with_suffix(".gz.new").open("wb") as target,
        ):
            with gzip.GzipFile(
                filename="", mode="wb", fileobj=target, compresslevel=6, mtime=0
            ) as zipped:
                shutil.copyfileobj(source, zipped)
        compressed.with_suffix(".gz.new").replace(compressed)
        if args.database:
            postgis(items, manifest, args.database)
    print(
        json.dumps(
            {
                "counts": counts,
                "size_bytes": args.out.stat().st_size,
                "timestamp": timestamp,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    run()

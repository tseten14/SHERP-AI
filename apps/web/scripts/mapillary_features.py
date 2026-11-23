"""Read Mapillary v4 feature tiles for one bounded inventory refresh."""

import math
import os
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError


def category(value, signs):
    if signs:
        for code, subclass in (
            ("stop", "stop"),
            ("yield", "give_way"),
            ("speed-limit", "speed_limit"),
            ("no-parking", "no_parking"),
        ):
            if code in value:
                return "traffic", subclass
        return "traffic", "traffic_sign"
    for code, group, subtype in (
        ("traffic-light", "traffic", "traffic_signals"),
        ("crosswalk", "traffic", "crossing"),
        ("fire-hydrant", "furniture", "fire_hydrant"),
        ("street-light", "furniture", "street_lamp"),
        ("bench", "furniture", "bench"),
        ("trash-can", "furniture", "waste_basket"),
        ("pole", "furniture", "pole"),
        ("bollard", "furniture", "bollard"),
        ("bike-rack", "transit", "bicycle_parking"),
        ("mailbox", "furniture", "post_box"),
    ):
        if code in value:
            return group, subtype
    return "furniture", value.split("--")[-1].replace("-", "_")


def download(bounds, feature):
    import mercantile
    from mapbox_vector_tile import decode

    token = os.environ["MAP_MAPILLARY_TOKEN"]
    seen = set()
    for tile in mercantile.tiles(*bounds, zooms=14):
        for kind in ("point", "traffic_sign"):
            url = f"https://tiles.mapillary.com/maps/vtp/mly_map_feature_{kind}/2/{tile.z}/{tile.x}/{tile.y}"
            request = Request(url, headers={"Authorization": "OAuth " + token})
            for attempt in range(3):
                try:
                    with urlopen(request, timeout=20) as reply:
                        data = reply.read()
                    break
                except HTTPError as error:
                    if error.code == 404:
                        data = b""
                        break
                    if error.code != 429 or attempt == 2:
                        raise
                    time.sleep(min(60, int(error.headers.get("Retry-After", "5"))))
            for layer in (
                decode(data, default_options={"y_coord_down": True}).values()
                if data
                else ()
            ):
                for row in layer["features"]:
                    props = row["properties"]
                    ident = props.get("id", row.get("id"))
                    value = props.get("value") or props.get("object_value")
                    if ident is None or not value or row["geometry"]["type"] != "Point":
                        continue
                    key = f"{kind}/{ident}"
                    if key in seen:
                        continue
                    x, y = row["geometry"]["coordinates"]
                    n = 2**tile.z
                    lon = 360 * (tile.x + x / layer["extent"]) / n - 180
                    lat = math.degrees(
                        math.atan(
                            math.sinh(
                                math.pi * (1 - 2 * (tile.y + y / layer["extent"]) / n)
                            )
                        )
                    )
                    if bounds[0] <= lon <= bounds[2] and bounds[1] <= lat <= bounds[3]:
                        seen.add(key)
                        yield feature(
                            "mapillary",
                            key,
                            category(value, kind == "traffic_sign"),
                            "Point",
                            [lon, lat],
                            {"object_value": value},
                        )
            time.sleep(0.12)

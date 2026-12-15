import json

import numpy as np
import pytest

from telemetry import Matcher, Timeline, lonlat, xy


def test_sync():
    feed = Timeline(
        "t,lat,lon,speed_mps,ax,accuracy_m\n0,42,-83,2,-4,4\n1,42,-82.9999,4,-3,8\n2,2,-82,2,0,3\n5,42,-83,1,0,2",
        "csv",
        1,
        100,
    )
    assert feed.at(0.5) is None and feed.at(4) is None and feed.rejected == 1
    assert feed.at(1.50005)["speed_mps"] == pytest.approx(3)
    assert feed.at(1.5)["accuracy_m"] == 8 and "ax" not in feed.at(1.5)
    assert Timeline("t,ax,gz\n0,-4,0\n.1,-6,.4", "csv").at(0.05)["ax"] == -5
    for text in ["t,lat,lon\n0,91,5", "t,ax\n0,nan", "t,gz\n2,1\n2,2"]:
        with pytest.raises(ValueError):
            Timeline(text, "csv")


def test_formats():
    xml = '<gpx xmlns="test"><trk><trkseg><trkpt lat="42" lon="-83"><time>2020-03-01T00:00:00Z</time></trkpt></trkseg></trk></gpx>'
    assert Timeline(xml, "gpx").at(0)["lat"] == 42
    accurate = xml.replace(
        "</trkpt>", "<extensions><accuracy_m>5</accuracy_m></extensions></trkpt>"
    )
    assert Timeline(accurate, "gpx").at(0)["accuracy_m"] == 5
    sentence = "$GPRMC,123519,A,4807.038,N,01131.000,E,022.4,084.4,230394,003.1,W*6A"
    assert Timeline(sentence, "nmea").at(0)["speed_mps"] == pytest.approx(
        11.52355, abs=0.001
    )
    with pytest.raises(ValueError):
        Timeline(sentence[:-1] + "0", "nmea")


def test_match():
    origin = (-83, 42)
    assert np.allclose(xy(origin, lonlat(origin, [50, 26])), [50, 26])
    geo = {
        "type": "FeatureCollection",
        "features": [
            {
                "id": j,
                "geometry": {
                    "type": "LineString",
                    "coordinates": [lonlat(origin, [x, j]) for x in (0, 180)],
                },
            }
            for j in (0, 8)
        ],
    }
    matcher = Matcher(json.dumps(geo))
    assert matcher.match(None) is None
    lon, lat = lonlat(origin, [20, 3])
    m = matcher.match({"t": 0, "lon": lon, "lat": lat, "accuracy_m": 9})
    assert (
        m["segment"] == "0" and m["ambiguous"] and m["residual_m"] == pytest.approx(3)
    )


def test_camera_only():
    from audit import combine, site

    def sample(t, lon):
        return site(
            "stop sign",
            {"lon": lon, "lat": 42, "source": "csv", "accuracy_m": 4},
            None,
            "clip",
            t,
            1,
            0.8,
        )

    a = sample(0, -83)
    assert combine(a, sample(1, -83))
    assert not combine(a, sample(5, -83))
    assert combine(a, sample(30, -83), True)
    assert not combine(a, sample(30, -82), True)
    assert a["properties"]["count"] == 3
    assert site("paint", None, None, "clip", 0, 1, 0.7)["geometry"] is None


def test_alignment_utilities_and_survey_clock():
    from audit import combine, site
    from calibrate import camera, clock

    fit = clock([(0, 1), (100, 101.02), (200, 201.04)])
    assert fit["offset_s"] == 1 and fit["drift_ppm"] == 200
    with pytest.raises(ValueError):
        clock([(1, 0), (0, 1)])
    c = camera(640, 360, 90, 180, 1.4)
    assert c["focal_px"] == pytest.approx(320) and c["pitch_deg"] == 0

    def dated(t):
        return site(
            "paint",
            {"lat": 42, "lon": -83, "source": "gpx", "source_time": t, "accuracy_m": 5},
            None,
            "test",
            0,
            1,
            0.7,
        )

    a = dated(500)
    assert combine(a, dated(100), True)
    assert a["properties"]["first_observed_utc"] < a["properties"]["last_observed_utc"]


@pytest.mark.parametrize(
    "share,offset,expected", [(True, -10, [0, 1]), (True, 10, []), (False, -10, [])]
)
def test_clip_route_after_clock_alignment(tmp_path, share, offset, expected):
    from models import Options
    from sensors import Sensors

    (tmp_path / "telemetry").write_text(
        "t,lat,lon\n0,42,-83\n10,42.0001,-83\n11,42.0002,-83\n60,42.0003,-83"
    )
    sensors = Sensors(
        tmp_path, Options(telemetry="csv", location=share, offset_s=offset), "clip"
    )
    sensors.finish([], last_frame_s=1)
    features = json.loads((tmp_path / "sites.geojson").read_text())["features"]
    assert [f["properties"]["t"] for f in features] == expected

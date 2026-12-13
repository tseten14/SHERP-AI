import json

import pytest
from geodata_engine import ingestion
from geodata_engine.ingestion import IngestionRequest, process
from pyproj import Transformer

PROVENANCE = {
    "source": "Test survey",
    "source_url": "https://example.test/survey",
    "license": "CC0-1.0",
}


def item(feature_id, geometry, **properties):
    return {
        "type": "Feature",
        "id": feature_id,
        "geometry": geometry,
        "properties": {"feature_type": "test_feature", **properties},
    }


def collection(*items):
    return json.dumps({"type": "FeatureCollection", "features": items})


def make_request(*features, **changes):
    return IngestionRequest.model_validate(
        {
            "dataset_id": "test-data",
            "format": "geojson",
            "purpose": "map",
            "map_id": "test-map",
            "provenance": PROVENANCE,
            "content": collection(*features),
            **changes,
        }
    )


def test_reproject_csv_axis_order_and_retain_numeric_looking_identifiers():
    lon, lat = -83.74, 42.28
    x, y = Transformer.from_crs("OGC:CRS84", "EPSG:3857", always_xy=True).transform(
        lon, lat
    )
    result = process(
        make_request(
            format="csv",
            source_crs="EPSG:3857",
            content=f"id,feature_type,x,y,label\n001,bridge,{x},{y},test\n",
        )
    )
    assert result.report()["error_count"] == 0
    assert result.features[0].id == "001"
    assert result.features[0].geometry.coordinates == pytest.approx([lon, lat])
    assert result.features[0].properties == {"label": "test"}


def test_geojson_declares_projected_crs_and_rejects_conflicting_crs():
    content = json.dumps(
        {
            "type": "FeatureCollection",
            "crs": {"type": "name", "properties": {"name": "EPSG:3857"}},
            "features": [item("one", {"type": "Point", "coordinates": [1000, 1000]})],
        }
    )
    result = process(make_request(content=content))
    assert result.source_crs == "EPSG:3857"
    assert result.features[0].geometry.coordinates == pytest.approx(
        [0.008983152841, 0.008983152804]
    )
    conflict = process(make_request(content=content, source_crs="EPSG:4326"))
    assert conflict.issues[0]["code"] == "crs_conflict"


def test_repair_is_explicit_and_issues_show_duplicate_and_conflicting_ids():
    polygon = item(
        "bow",
        {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]]},
    )
    rejected = process(make_request(polygon))
    assert rejected.error_count == 1
    repaired = process(make_request(polygon, polygon, repair_invalid=True))
    assert repaired.error_count == 0
    assert repaired.features[0].geometry.type == "MultiPolygon"
    assert repaired.report()["duplicate_count"] == 1
    assert {issue["code"] for issue in repaired.issues} == {
        "geometry_repaired",
        "duplicate_feature",
    }
    changed = {**polygon, "geometry": {"type": "Point", "coordinates": [0, 0]}}
    conflict = process(make_request(polygon, changed, repair_invalid=True))
    assert conflict.error_count == 1
    assert conflict.issues[-1]["code"] == "conflicting_feature_id"


@pytest.mark.parametrize(
    ("geometry", "code"),
    [
        (None, "missing_coordinates"),
        ({"type": "Point", "coordinates": [42, 95]}, "invalid_coordinates"),
        ({"type": "Point", "coordinates": [0, 0, 1]}, "invalid_coordinates"),
        (
            {"type": "LineString", "coordinates": [[179, 0], [-179, 0]]},
            "antimeridian_crossing",
        ),
        (
            {"type": "Polygon", "coordinates": [[[0, 0], [1, 1], [1, 0], [0, 1]]]},
            "invalid_ring",
        ),
    ],
)
def test_reports_unusable_geometry(geometry, code):
    result = process(make_request(item("one", geometry)))
    assert result.error_count == 1
    assert result.issues[0]["code"] == code


def test_matching_full_coverage_and_intentionally_empty_observation():
    request = make_request(
        purpose="observation",
        map_id=None,
        coverage=[-1, -1, 1, 1],
        quality={"registration_error_m": 1.25, "complete_feature_types": ["crosswalk"]},
    )
    assert process(request).error_count == 0
    request = request.model_copy(
        update={
            "content": collection(
                item("one", {"type": "Point", "coordinates": [2, 0]})
            ),
        }
    )
    assert process(request).issues[0]["code"] == "coverage_mismatch"


def test_observation_rejects_unsubstantiated_completeness():
    with pytest.raises(ValueError, match="Completeness requires"):
        make_request(
            purpose="observation",
            map_id=None,
            quality={"complete_feature_types": ["crosswalk"]},
        )


def test_coordinate_budget_applies_across_spark_partitions(monkeypatch):
    monkeypatch.setattr(ingestion, "MAX_POSITIONS", 3)
    features = [
        item(str(number), {"type": "Point", "coordinates": [number, 0]})
        for number in range(4)
    ]
    result = process(make_request(*features))
    assert [feature.id for feature in result.features] == ["0", "1", "2"]
    assert result.metrics["categories"] == {"valid": 4}
    assert [(issue["code"], issue["row"]) for issue in result.issues] == [
        ("position_limit", 4),
    ]


def test_dataframe_parity_and_partial_report():
    good = item("001", {"type": "Point", "coordinates": [-83, 42]})
    request = make_request(
        *([good] * 1998), item("", good["geometry"]), item("bad", None)
    )
    a, b = [process(request, partitions=n) for n in (1, 4)]
    assert a.features == b.features and a.source_rows == b.source_rows == [1]
    assert a.metrics["categories"] == b.metrics["categories"]
    assert a.metrics["categories"]["duplicate_feature"] == 1997
    assert a.metrics["categories"]["valid"] == 1
    assert a.issues == b.issues and len(a.issues) == 100
    assert a.issue_count == b.issue_count == 1999
    assert a.report()["rejected_count"] == 2 and a.duplicate_count == 1997
    assert a.error_count == 2


def test_csv_row_failures_are_local():
    result = process(
        make_request(
            format="csv",
            content="id,feature_type,longitude,latitude\n001,bridge,1,2\n002,bridge,1\n003,,1,2\n004,bridge,nan,1",
        )
    )
    assert result.source_rows == [1]
    assert [i["row"] for i in result.issues] == [2, 3, 4]
    assert result.report()["rejected_count"] == 3


def test_source_limits_and_invalid_documents():
    from pydantic import ValidationError

    for content in ("", "é" * 1000001):
        with pytest.raises(ValidationError):
            make_request(content=content)
    for content, code in [
        ("bad", "invalid_geojson"),
        (collection(), "empty_dataset"),
        (collection(*([{}] * 2001)), "feature_limit"),
    ]:
        assert process(make_request(content=content)).issues[0]["code"] == code
    assert (
        process(make_request(source_crs="EPSG:1234")).issues[0]["code"]
        == "unsupported_crs"
    )

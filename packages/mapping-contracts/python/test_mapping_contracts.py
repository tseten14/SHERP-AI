import pytest
from pydantic import ValidationError

from sherpai_mapping_contracts import Geometry, MapSnapshot, ObservationPackage


@pytest.mark.parametrize("coordinates", [[10**309, 0], [0, 0, 10**309], [0, -91], [True, 0]])
def test_geometry_rejects_out_of_range_positions(coordinates):
    with pytest.raises(ValidationError, match="finite longitude/latitude position"):
        Geometry(type="Point", coordinates=coordinates)


def test_polygon_requires_a_closed_ring():
    with pytest.raises(ValidationError, match="rings must close"):
        Geometry(type="Polygon", coordinates=[[[0, 0], [0, 1], [1, 0], [1, 1]]])


def test_observation_capture_time_carries_its_offset():
    params = {"observation_id": "example", "source": "test", "features": [], "provenance": {"source": "test"}}
    with pytest.raises(ValidationError, match="timezone"):
        ObservationPackage.model_validate({**params, "captured_at": "2026-12-03T13:00:00"})
    observation = ObservationPackage.model_validate({**params, "captured_at": "2026-12-03T13:00:00-05:00"})
    assert observation.model_dump(mode="json")["captured_at"] == "2026-12-03T13:00:00-05:00"


def test_normalized_snapshot_enforces_crs_and_unique_ids():
    feature = {"id": "dupe", "feature_type": "sign", "geometry": {"type": "Point", "coordinates": [0, 0]}}
    params = {"map_id": "map", "version_id": "test", "provenance": {"source": "test"}}
    with pytest.raises(ValidationError, match="OGC:CRS84"):
        MapSnapshot.model_validate({**params, "crs": "EPSG:3857", "features": []})
    with pytest.raises(ValidationError, match="Duplicate feature IDs"):
        MapSnapshot.model_validate({**params, "features": [feature, feature]})

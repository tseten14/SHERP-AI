"""Paint-later pins are stored without running segmentation or changing a cell."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from helpers import square_poly


@pytest.fixture()
def client(tmp_db):
    import review_api

    return TestClient(review_api.app)


def test_pin_does_not_change_cell_status_and_failed_pin_can_be_recorded(con, client):
    con.execute(
        "INSERT INTO grid_review_section(cell_id, status, reviewer) VALUES ('r1c1', 'complete', 'ada')"
    )
    con.execute(
        "INSERT INTO grid_community_review(cell_id, status) VALUES ('r1c1', 'reviewed')"
    )
    con.commit()

    created = client.post("/api/paint-later", json={"lat": 42.25, "lng": -83.75})
    assert created.status_code == 200
    point = created.json()
    assert point["status"] == "queued"
    assert point["cell_id"]

    listed = client.get("/api/paint-later")
    assert listed.status_code == 200
    assert listed.json()["points"][0]["id"] == point["id"]

    failed = client.post(f"/api/paint-later/{point['id']}/result", json={"error": "no roof"})
    assert failed.status_code == 200
    assert failed.json()["status"] == "failed"
    assert failed.json()["error"] == "no roof"

    cell = con.execute(
        "SELECT status, reviewer FROM grid_review_section WHERE cell_id = 'r1c1'"
    ).fetchone()
    community = con.execute(
        "SELECT status FROM grid_community_review WHERE cell_id = 'r1c1'"
    ).fetchone()
    assert cell["status"] == "complete"
    assert cell["reviewer"] == "ada"
    assert community["status"] == "reviewed"


def test_finished_paint_stays_pending_and_leaves_the_cell_alone(con, client):
    from helpers import insert_detection

    con.execute(
        "INSERT INTO grid_review_section(cell_id, status) VALUES ('r2c2', 'complete')"
    )
    con.commit()
    created = client.post("/api/paint-later", json={"lat": 42.26, "lng": -83.74})
    point_id = created.json()["id"]
    det_id = insert_detection(con, geom=square_poly(-83.74, 42.26), status="pending", model="paint")

    done = client.post(
        f"/api/paint-later/{point_id}/result", json={"detection_id": det_id}
    )
    assert done.status_code == 200
    assert done.json()["status"] == "done"
    assert done.json()["detection_id"] == det_id

    stored = con.execute(
        "SELECT review_status, model FROM detection WHERE id = %s", (det_id,)
    ).fetchone()
    assert stored["review_status"] == "pending"
    assert stored["model"] == "paint"
    assert con.execute(
        "SELECT status FROM grid_review_section WHERE cell_id = 'r2c2'"
    ).fetchone()["status"] == "complete"


def test_atomic_save_is_idempotent_and_keeps_roof_pending(con, client):
    point = client.post("/api/paint-later", json={"lat": 42.25, "lng": -83.75}).json()
    url = f"/api/paint-later/{point['id']}/save"
    # The client cannot turn a queued roof into an approved building via this route.
    body = {"geometry": square_poly(-83.75, 42.25), "status": "confirmed"}
    first = client.post(url, json=body, headers={"X-Reviewer": "momi"})
    second = client.post(url, json=body)
    assert first.status_code == second.status_code == 200
    assert first.json()["properties"]["id"] == second.json()["properties"]["id"]
    assert first.json()["properties"]["status"] == "pending"
    assert con.execute("SELECT COUNT(*) n FROM detection").fetchone()["n"] == 1
    assert con.execute("SELECT actor FROM detection_event").fetchone()["actor"] == "momi"
    assert client.get("/api/paint-later").json()["points"] == []
    assert client.get("/api/paint-later?include_done=true").json()["points"][0]["status"] == "done"
    assert client.post(f"/api/paint-later/{point['id']}/result", json={"error": "late failure"}).status_code == 409


def test_atomic_save_rolls_back_both_pin_and_building_on_failure(con, client, monkeypatch):
    import scan_store

    point = client.post("/api/paint-later", json={"lat": 42.25, "lng": -83.75}).json()
    original = scan_store.insert_manual_detection

    def fail_after_insert(*args, **kwargs):
        original(*args, **kwargs)
        raise ValueError("save failed")

    monkeypatch.setattr(scan_store, "insert_manual_detection", fail_after_insert)
    res = client.post(f"/api/paint-later/{point['id']}/save", json={"geometry": square_poly(-83.75, 42.25)})
    assert res.status_code == 400
    assert con.execute("SELECT COUNT(*) n FROM detection").fetchone()["n"] == 0
    assert client.get("/api/paint-later").json()["points"][0]["status"] == "queued"


def test_concurrent_reviewers_save_one_roof(con, client):
    from concurrent.futures import ThreadPoolExecutor

    point = client.post("/api/paint-later", json={"lat": 42.25, "lng": -83.75}).json()

    def save(_):
        return client.post(f"/api/paint-later/{point['id']}/save", json={"geometry": square_poly(-83.75, 42.25)})

    with ThreadPoolExecutor(max_workers=2) as workers:
        responses = list(workers.map(save, range(2)))
    assert [r.status_code for r in responses] == [200, 200]
    assert len({r.json()["properties"]["id"] for r in responses}) == 1
    assert con.execute("SELECT COUNT(*) n FROM detection").fetchone()["n"] == 1


@pytest.mark.parametrize("lat,lng", [(91, 0), (0, 181), (-91, 0)])
def test_pin_rejects_invalid_coordinates(client, lat, lng):
    assert client.post("/api/paint-later", json={"lat": lat, "lng": lng}).status_code == 422


def test_can_queue_a_roof_outside_the_study_grid(client):
    outside = client.post("/api/paint-later", json={"lat": -33.86, "lng": 151.21})
    assert outside.status_code == 200
    assert outside.json()["status"] == "queued"
    assert outside.json()["cell_id"] is None


def test_legacy_boundary_failure_can_be_retried_and_saved(con, client):
    point = con.execute(
        "INSERT INTO paint_later_point(lat, lng, status, error)"
        " VALUES (42.28380, -83.80567, 'failed', 'Point must be inside Ann Arbor city limits.') RETURNING id"
    ).fetchone()
    con.commit()

    listed = client.get("/api/paint-later").json()["points"]
    assert listed[0]["id"] == point["id"]
    assert listed[0]["status"] == "queued"
    assert listed[0]["error"] is None
    saved = client.post(
        f"/api/paint-later/{point['id']}/save", json={"geometry": square_poly(-83.80567, 42.28380)}
    )
    assert saved.status_code == 200
    assert saved.json()["properties"]["status"] == "pending"
    assert client.get("/api/paint-later").json()["points"] == []


@pytest.mark.parametrize("lat,lng", [(42.28380, -83.80567), (-33.86, 151.21)])
def test_click_to_paint_keeps_the_roof_outside_ann_arbor(client, monkeypatch, lat, lng):
    import review_api

    class Model:
        def scan(self, tile):
            return {"features": [{
                "type": "Feature", "geometry": square_poly(lng, lat, half_deg=0.00004), "properties": {},
            }]}

    monkeypatch.setattr(review_api, "fetch_paint_image", lambda bbox, size: b"imagery")
    monkeypatch.setattr(review_api.models, "get_model", lambda name: Model())
    painted = client.post("/api/paint", json={"center": [lat, lng]})
    assert painted.status_code == 200
    feature, = painted.json()["features"]
    assert 25 < feature["properties"]["area_m2"] < 75


def test_paint_uses_world_imagery_when_the_configured_crop_is_blank(monkeypatch):
    from io import BytesIO
    from types import SimpleNamespace

    from PIL import Image
    import imagery

    def png(image):
        out = BytesIO()
        image.save(out, "PNG")
        return out.getvalue()

    blank = Image.new("RGB", (2, 2), "white")
    world = blank.copy()
    world.putpixel((0, 0), (128, 128, 128))
    world_bytes = png(world)

    def response(url, **kwargs):
        content = world_bytes if url == imagery.config.ESRI_EXPORT_URL else png(blank)
        return SimpleNamespace(content=content, headers={"Content-Type": "image/png"}, raise_for_status=lambda: None)

    monkeypatch.setattr(imagery.requests, "get", response)
    assert imagery.fetch_paint_image((151.2, -33.9, 151.21, -33.89), (2, 2)) == world_bytes

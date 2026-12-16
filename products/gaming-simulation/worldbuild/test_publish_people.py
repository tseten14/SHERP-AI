"""Exercise a pedestrian-only update on a tiny, packageable city."""

import json
from pathlib import Path
import shutil
import tempfile
import unittest

import publish_people as people
from package_city import ROAM, checksum, city_files


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value) if isinstance(value, dict) else value)
    return checksum(path)


def snapshot(city):
    return {
        str(p.relative_to(city)): checksum(p) for p in city.rglob("*") if p.is_file()
    }


class PublishPeopleTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.profile = Path(tmp.name).resolve()
        self.prior = self.profile / "original"
        self.city = self.profile / "ann-arbor"
        pack = self.prior / "native/test.pck"
        name = "city-" + write(pack, "geometry") + ".pck"
        pack.rename(pack.with_name(name))
        world = dict(version=1, cityPack=name, crs="EPSG:32617", chunks={"0_0": {}})
        write(self.prior / "world.json", world)
        files = {f: write(self.prior / "roam-test" / f, f) for f in ROAM | {"0_0.res"}}
        write(
            self.prior / "free-roam.json",
            dict(
                version=1,
                cityPack=name,
                directory="roam-test",
                sha256=files,
                navigation=["0_0"],
            ),
        )
        for file in (
            "network.json network-full.json lanes.json route.json furniture.json "
            "landmarks.json views.json street-review.json raw/boundary.geojson "
            "city-build/cells.json credits/NAIP_2024.txt credits/SOURCES.md "
            "credits/campus-facades-license.txt credits/sources.json"
        ).split():
            write(self.prior / file, file)
        write(
            self.prior / "inventory.json",
            dict(
                boundary_sha256="abc",
                sha256="def",
                pilot_sha256="ghi",
                buffer_m=220,
                source="gis",
            ),
        )
        write(
            self.prior / "raw/city-rasters/manifest.json",
            dict(
                extent=dict(boundary_sha256="abc", source="gis"),
                attribution="test",
                naip_primary_scenes=[],
                naip_catalog_checked=True,
            ),
        )
        write(self.prior / people.CREDITS, {"sedan": "vehicle", "walker": "prior"})
        shutil.copytree(self.prior, self.city)
        src = self.profile / "people"
        credits = {}
        for actor, slug in people.ACTORS.items():
            credits[actor] = dict(
                model=slug,
                url=f"https://tevy.dev/models/{slug}/v1/lod0.glb",
                rigged=True,
                license="CC0-1.0",
                sha256=write(src / "src" / (slug + ".glb"), slug),
            )
        write(src / "sources.json", credits)
        for scene in people.SCENES:
            write(src / "staged" / scene, "RSCC" + scene)

    def test_only_three_scenes_and_two_records_change(self):
        before = snapshot(self.prior)
        people.publish(self.profile)
        people.verify(self.profile, self.prior)
        after = snapshot(self.city)
        self.assertEqual(before.keys(), after.keys())
        self.assertEqual(
            {key for key in before if before[key] != after[key]},
            {
                "free-roam.json",
                people.CREDITS,
                *("roam-test/" + n for n in people.SCENES),
            },
        )
        self.assertEqual(city_files(self.city, self.profile / "package"), 1)
        (self.city / "lanes.json").write_text("changed")
        with self.assertRaisesRegex(ValueError, "lanes.json"):
            people.verify(self.profile, self.prior)

    def test_refuse_installed_or_bad_input_without_partial_writes(self):
        marker = self.profile / ".installed"
        marker.touch()
        with self.assertRaisesRegex(ValueError, "installed"):
            people.publish(self.profile)
        marker.unlink()
        last = self.profile / "people/staged/pedestrian.scn"
        for bad in ("corrupt", "RSCC/Users/author"):
            last.write_text(bad)
            with self.assertRaises(ValueError):
                people.publish(self.profile)
            self.assertEqual(snapshot(self.city), snapshot(self.prior))

    def test_detect_unrelated_gameplay_change_even_if_rehashed(self):
        people.publish(self.profile)
        sha = write(self.city / "roam-test/0_0.res", "changed navigation")
        with self.assertRaisesRegex(ValueError, "checksum mismatch"):
            people.verify(self.profile, self.prior)
        catalog = self.city / "free-roam.json"
        game = people.read(catalog)
        game["sha256"]["0_0.res"] = sha
        write(catalog, game)
        with self.assertRaisesRegex(ValueError, "catalog changes"):
            people.verify(self.profile, self.prior)


if __name__ == "__main__":
    unittest.main()

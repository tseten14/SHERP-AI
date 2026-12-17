"""Exercise the optional single-building copy without starting Godot."""

from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from package_city import munger_files  # noqa: E402


class MungerFilesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.profile = Path(tmp.name).resolve() / "profile"
        self.root = self.profile.parent / "output"
        for base in (self.profile, self.root / "data"):
            (base / "ann-arbor/credits").mkdir(parents=True)
            (base / "ann-arbor/world.json").write_text('{"cityPack":"test.pck"}')
        self.scene = self.profile / "prototypes/munger-v1.scn"
        self.scene.parent.mkdir()

    def test_only_the_named_scene_shader_and_credit_are_added(self):
        self.scene.write_bytes(b"RSCCtest")
        self.scene.with_name("reference.jpg").touch()
        munger_files(self.profile, self.root)
        self.assertEqual(
            {str(p.relative_to(self.root)) for p in self.root.rglob("*") if p.is_file()},
            {
                "data/ann-arbor/world.json",
                "data/ann-arbor/credits/munger.txt",
                "data/prototypes/munger-v1.scn",
                "native/free_roam/munger_finish.gdshader",
            },
        )

    def test_mismatched_pack_is_rejected_before_copying(self):
        (self.profile / "ann-arbor/world.json").write_text('{"cityPack":"other.pck"}')
        with self.assertRaisesRegex(ValueError, "same pack"):
            munger_files(self.profile, self.root)

    def test_symlink_rejected(self):
        self.scene.symlink_to(self.profile / "ann-arbor/world.json")
        with self.assertRaisesRegex(ValueError, "unsafe build input"):
            munger_files(self.profile, self.root)

    def test_invalid_scene_rejected(self):
        self.scene.write_bytes(b"wrong")
        with self.assertRaisesRegex(ValueError, "compressed Munger"):
            munger_files(self.profile, self.root)


if __name__ == "__main__":
    unittest.main()

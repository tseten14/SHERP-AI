"""Offline corruption checks using a 2 m × 3 m synthetic triangle."""

import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

import asset_registry as registry


class RegistryTest(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name).resolve()
        self.file = self.root / "triangle.glb"
        self.binary = struct.pack("<9f3Hxx", 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 1, 2)
        self.doc = {
            "asset": {"version": "2.0"},
            "buffers": [{"byteLength": 42}],
            "bufferViews": [
                {"buffer": 0, "byteLength": 36},
                {"buffer": 0, "byteOffset": 36, "byteLength": 6},
            ],
            "accessors": [
                {
                    "type": "VEC3",
                    "componentType": 5126,
                    "bufferView": 0,
                    "count": 3,
                    "min": [0, 0, 0],
                    "max": [2, 3, 0],
                },
                {"type": "SCALAR", "componentType": 5123, "bufferView": 1, "count": 3},
            ],
            "nodes": [{"mesh": 0, "translation": [4, 2, 1]}],
            "scenes": [{"nodes": [0]}],
            "meshes": [
                {
                    "primitives": [
                        {"attributes": {"POSITION": 0}, "indices": 1, "material": 0}
                    ]
                }
            ],
            "materials": [{"name": "stone"}],
        }

    def glb(self):
        payload = json.dumps(self.doc).encode()
        payload += b" " * (-len(payload) % 4)
        data = struct.pack(
            "<4sIII4s",
            b"glTF",
            2,
            28 + len(payload) + len(self.binary),
            len(payload),
            b"JSON",
        )
        return (
            data
            + payload
            + struct.pack("<I4s", len(self.binary), b"BIN\0")
            + self.binary
        )

    def check_invalid(self, reason):
        self.file.write_bytes(self.glb())
        with self.assertRaisesRegex(ValueError, reason):
            registry.inspect(self.file)

    def test_bounds_include_node_transform(self):
        self.file.write_bytes(self.glb())
        result = registry.inspect(self.file)
        self.assertEqual(result["bounds_m"], [[4, 2, 1], [6, 5, 1]])
        self.assertEqual(result["dimensions_m"], [2, 3, 0])
        self.assertEqual(result["triangles"], 1)
        self.assertEqual(result["sha256"], hashlib.sha256(self.glb()).hexdigest())

    def test_corrupt_headers(self):
        raw = self.glb()
        for data in [
            raw[:-1],
            raw + b"abc",
            b"evil" + raw[4:],
            raw[:4] + b"\0" * 4 + raw[8:],
        ]:
            self.file.write_bytes(data)
            with self.assertRaises(ValueError):
                registry.inspect(self.file)

    def test_external_reference(self):
        self.doc["buffers"][0]["uri"] = "https://example.invalid/model.bin"
        self.check_invalid("URI")

    def test_bad_accessors(self):
        self.doc["accessors"][0]["count"] = 5
        self.check_invalid("Accessor bounds")
        self.doc["accessors"][0].update(count=3, max=[1, 1, 1])
        self.check_invalid("extrema")
        self.binary = struct.pack("<f", float("nan")) + self.binary[4:]
        self.check_invalid("Nonfinite")

    def test_invalid_indices(self):
        self.binary = self.binary[:40] + struct.pack("<Hxx", 3)
        self.check_invalid("indices")

    def test_invalid_material(self):
        self.doc["materials"][0]["pbrMetallicRoughness"] = {"roughnessFactor": 2}
        self.check_invalid("PBR")
        self.doc["materials"] = [{"normalTexture": {"index": 0}}]
        self.check_invalid("reference")

    def test_bad_scene(self):
        self.doc["nodes"][0]["children"] = [0]
        self.check_invalid("Repeated")
        self.doc["nodes"][0]["children"] = [-1]
        self.check_invalid("reference")

    def test_oversized_and_mislabeled_images(self):
        with patch.object(registry, "MAX_BYTES", 32):
            self.check_invalid("size or type")
        from io import BytesIO
        from PIL import Image

        image = BytesIO()
        Image.new("RGB", (4, 4)).save(image, format="PNG")
        with self.assertRaisesRegex(ValueError, "Image type"):
            registry.image_size(image.getvalue(), "image/jpeg")

    def test_missing_uv(self):
        from io import BytesIO
        from PIL import Image

        image = BytesIO()
        Image.new("RGB", (4, 4)).save(image, format="PNG")
        blob = image.getvalue()
        self.doc["images"] = [{"bufferView": 2, "mimeType": "image/png"}]
        self.doc["textures"] = [{"source": 0}]
        self.doc["materials"] = [{"normalTexture": {"index": 0}}]
        self.doc["bufferViews"].append(
            {"buffer": 0, "byteOffset": 44, "byteLength": len(blob)}
        )
        self.doc["buffers"][0]["byteLength"] = 44 + len(blob)
        self.binary += blob + b"\0" * (-len(blob) % 4)
        self.check_invalid("Material UV")

    def test_stale_facade_layer(self):
        (self.root / "facade-detail.json").write_text(
            '{"0_0":{"sha256":"old","boxes":[]}}'
        )
        with self.assertRaisesRegex(ValueError, "Stale"):
            registry.finishes(self.root, {"0_0": {"sha256": "new"}})

    def test_unsafe_paths(self):
        (self.root / "link").symlink_to(self.root.parent)
        for name in ("../other.glb", "/absolute.glb", "link/asset.glb"):
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                registry.local(self.root, name)

    def test_unrecognized_sources(self):
        (self.root / "credits").mkdir()
        (self.root / "credits/sources.json").write_text('{"sources":[]}')
        with self.assertRaisesRegex(ValueError, "Unrecognized"):
            registry.verify_sources(self.root)

    def test_check_never_replaces_baseline(self):
        with (
            patch.object(registry, "DATA", self.root),
            patch.object(registry, "registry", return_value={"v": 1}) as build,
        ):
            registry.publish()
            registry.publish(check=True)
            build.return_value = {"v": 2}
            with self.assertRaisesRegex(ValueError, "drift"):
                registry.publish(check=True)
            self.assertEqual(registry.read(self.root / "asset-registry.json"), {"v": 1})


if __name__ == "__main__":
    unittest.main()

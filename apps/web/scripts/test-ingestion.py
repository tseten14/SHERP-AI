"""Exercise the same spatial deduplication used by the bulk loader."""

import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "ingest", Path(__file__).with_name("ingest-city.py")
)
ingest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ingest)


class DeduplicationTest(unittest.TestCase):
    def test_preserve_provenance_and_neighbouring_trees(self):
        def tree(source, ident, offset):
            return ingest.feature(
                source,
                ident,
                ("greenery", "tree"),
                "Point",
                [-83.74 + offset / ingest.METRES_X, 42.27],
                {},
            )

        objects = ingest.deduplicate(
            [
                tree("city", "1", 0),
                tree("osm", "2", 4.9),
                tree("osm", "3", 6),
                tree("osm", "4", 8),
            ]
        )
        self.assertEqual(len(objects), 3)
        refs = json.loads(objects[0]["properties"]["source_refs"])
        self.assertEqual([row["source_id"] for row in refs], ["1", "2"])


if __name__ == "__main__":
    unittest.main()

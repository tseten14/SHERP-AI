import unittest

import numpy as np
from shapely.geometry import box

from gis.georef import GeorefBounds, bounds_to_geodataframe
from postprocess.vectorize import mask_to_building_detections


class SpatialIntegrity(unittest.TestCase):
    def test_viewport_projection(self):
        bounds = GeorefBounds(-30, 60, 30, 80, 400, 200)
        geometry = bounds_to_geodataframe([box(0, 0, 200, 100)], bounds).geometry.iloc[0]
        self.assertAlmostEqual(geometry.bounds[1], 72.59014795, places=6)
        self.assertAlmostEqual(geometry.bounds[0], -30, places=6)

    def test_scores_are_derived_from_inference(self):
        scores = np.zeros((256, 256), dtype=np.float32)
        scores[20:80, 20:80] = 0.78
        mask = (scores >= 0.5).astype(np.uint8) * 255
        detections = mask_to_building_detections(mask, probabilities=scores)
        self.assertEqual(len(detections), 1)
        self.assertAlmostEqual(detections[0]["confidence"], 0.78, places=2)

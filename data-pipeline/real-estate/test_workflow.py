"""Exercise the MCP worker boundary offline without access to any checkpoint."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

import render
import workflow


class WorkflowTest(unittest.TestCase):
    def test_slots_are_literal_and_typed(self):
        template = {"node": {"inputs": ["$frames", "$prompt", "keep $frames"]}}
        parsed = workflow.graph(template, {"$frames": 25, "$prompt": "$frames"})
        self.assertEqual(parsed["node"]["inputs"], [25, "$frames", "keep $frames"])
        with self.assertRaises(ValueError):
            workflow.graph(template, {"$width": 384})

    def test_unapproved_model_rejected_before_io(self):
        with patch.dict(os.environ, {"ESTATE_APPROVED_MODELS": ""}):
            with self.assertRaisesRegex(ValueError, "not approved"):
                next(workflow.generate(None, {"model": "ltx23"}, "", 2, 12, None))

    def test_graph_input_cleanup_and_output_validation(self):
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, {
            "ESTATE_APPROVED_MODELS": "ltx23", "ESTATE_WORKFLOWS": temp, "ESTATE_COMFY_INPUT": temp,
        }):
            folder = Path(temp)
            slots = ("photo", "frames", "width", "height", "fps", "prompt")
            (folder/"ltx23.json").write_text(json.dumps({key: "$"+key for key in slots}))
            image = Image.new("RGB", (192, 112), "white")

            async def simulate(graph, output, progress):
                args = json.loads(graph.read_text())
                self.assertTrue((folder/args.pop("photo")).is_file())
                self.assertEqual(args, dict(width=192, height=112, frames=5, fps=12, prompt="move"))
                render.encode([np.array(image) for _ in range(4)], image.size, 12, 4,
                              Path(output)/"example.mp4", 80)

            with patch.object(workflow, "execute", simulate):
                frames = list(workflow.generate(image, {"model": "ltx23"}, "move", 4, 12, None))
                self.assertEqual([f.shape for f in frames], [(112, 192, 3)]*4)
            self.assertFalse(list(folder.glob("*.png")))
            with patch.object(workflow, "execute", side_effect=InterruptedError):
                with self.assertRaises(InterruptedError):
                    list(workflow.generate(image, {"model": "ltx23"}, "move", 4, 12, None))
            self.assertFalse(list(folder.glob("*.png")))


if __name__ == "__main__":
    unittest.main()

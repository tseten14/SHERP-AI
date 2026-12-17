# MapDiff AI

The [web lab](../../../apps/web/src/features/mapping/mapdiff-lab.tsx) compares the bundled networks in the browser. The private [API](mapdiff_ai/api.py) scores a published map against a registered observation and sends proposals to GeoData for review.

| Task | Code and instructions |
| --- | --- |
| Inspect the model | [Executed notebook](MapDiff_AI.ipynb), [model](mapdiff_ai/model.py) and [evaluation](../../../../../../docs/MODEL_EVALUATION.md) |
| Train or fine-tune | [Training guide](../../docs/ML_TRAINING_GUIDE.md), [dataset](mapdiff_ai/dataset.py), [trainer](mapdiff_ai/train.py) and [evaluation code](mapdiff_ai/evaluate.py) |
| Investigate a result | [Geometry matching](mapdiff_ai/geometry.py), [prediction](mapdiff_ai/predict.py), [job storage](mapdiff_ai/jobs.py) and [tests](tests/) |
| Run the service | [Integrated setup](../../docs/DEPLOYMENT_GUIDE.md), [API and queue behavior](../../docs/MAPDIFF_AI.md) and [release terms](release/README.md) |

Keep experiment outputs separate from the bundled release. Changing the service checkpoint can change comparisons independently of the models in the browser lab.

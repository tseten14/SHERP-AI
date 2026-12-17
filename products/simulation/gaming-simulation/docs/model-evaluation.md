# Local AI asset generation

All inference is an offline authoring operation. Each test gets its own process and Python environment. Outputs go to the local model-tests directory. Runtime packages contain exported assets only.

| Model | Pinned download estimate, decimal GB | Inference and memory considerations |
| --- | --- | --- |
| MapAnything Apache | 4.914 GB safetensors plus 5,776-byte config. Revision 00f9c245bbcb60522d1ed7f9e9d88462c6e3f38a. | Official example selects CUDA or CPU. Device/autocast code recognizes MPS. Start with three synthetic views, 224 px, minibatch one and memory-efficient inference. CPU FP32 is a viable fallback to test. One full weight copy is about 4.9 GB, two are about 9.8 GB before activations, images and system overhead. No production Mac peak follows from this arithmetic. |
| Hunyuan3D Mini Shape | 3.820 GB for one FP16 safetensors file plus YAML, revision f90a0f7df7d5e6f71109cf333f6a95a0ae3194a6. The single-file loader reads grouped conditioner, VAE and diffusion weights. Separate VAE is 0.428 GB if needed. | The shape pipeline accepts an MPS device. Upstream handles CPU/MPS marching cubes. Start with RGBA input, no rembg, no painting, 128 extraction grid and chunked decoding. Upstream cites 6 GB VRAM for shape, 16 GB for shape plus texture for the 2.0 family. FP32 initialization plus FP16 weights could occupy roughly 11.5 GB before activations. Mini/Turbo can reduce generation work. CUDA rasterizer and differentiable renderer complicate texture painting. |
| UniRig | Articulation skeleton 1.440 GB and skin 4.375 GB, 5.815 GB combined, revision 36842e2b5947e9e60f89275b83208c8e74071c63. Alternative RigNet skeleton 0.622 GB. Dataset archives excluded. | Upstream generation specifies CUDA and at least 8 GB VRAM, flash-attn, spconv and PyG compiled operations. A smaller skeleton checkpoint only covers one stage. Coordinate quantization in a model name does not establish low-bit weight quantization or MPS operator support. No supported complete Apple sparse-kernel path established. |

Do not budget disk by summing every file in a model repository. Several variants duplicate weights in ckpt and safetensors formats. The two approved shape/reconstruction files total 8.734 GB. Reserve additional room for Python environments, caches and outputs, with temporary staging space if copying. Additional Hunyuan texture development would require a new estimate. Its standard de-lighting components alone total about 4.31 GB before painting and dependencies. No cloud execution is needed for the gameplay architecture.

The Blender alternative for UniRig creates an armature, attaches skin weights, rotates the pose bone and checks a measured 0.209 m vertex displacement in an evaluated mesh. This verifies local deformation. It does not validate learned skeleton prediction, realistic humanoid skinning or all-joint deformation. Blender armature authoring and weight painting can be used for offline production if UniRig remains CUDA-bound. Apple RealityKit PhotogrammetrySession is a separate macOS multi-view reconstruction candidate. A TripoSR environment and cached model also exist locally. Neither alternative was substituted for the requested model tests.

MapAnything's Apache checkpoint is the commercially permissive variant. Preserve its attribution and license. Hunyuan3D Mini uses Tencent's community license with territorial and use conditions. Keep provenance and review the terms before distributing model-derived assets. UniRig's published checkpoint card identifies MIT.

[MapAnything checkpoint](https://huggingface.co/facebook/map-anything-apache) · [Hunyuan3D mini](https://huggingface.co/tencent/Hunyuan3D-2mini) · [Tencent license](https://raw.githubusercontent.com/Tencent-Hunyuan/Hunyuan3D-2/main/LICENSE) · [UniRig weights](https://huggingface.co/VAST-AI/UniRig) · [UniRig requirements](https://github.com/VAST-AI-Research/UniRig) · [Apple PhotogrammetrySession](https://developer.apple.com/documentation/realitykit/photogrammetrysession)

## Results on the M5 Pro

Models ran one at a time. The files were verified against the Hugging Face LFS SHA-256 values. The three camera views came from the same original Blender vehicle. Decimal GB below refer to bytes divided by one billion. Process RSS and sampled Metal driver allocation overlap in unified memory and must not be added.

| Model and input | Load and setup | Inference plus export | Peak process RSS | Highest sampled Metal driver allocation | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| MapAnything Apache, 3 × 224 px, MPS FP32, minibatch 1 | 12.0 s | 3.52 s | 8.25 GB | 5.66 GB | 26,925 foreground points in a PLY. Predicted camera travel 1.638 m against 2.807 m known, approximately 42% short. |
| Hunyuan3D mini shape, single RGBA view, MPS FP16, 20 steps, 128-grid extraction | 44.1 s | 26.0 s | 9.88 GB | 6.75 GB | One watertight component, 48,912 vertices and 97,820 triangles exported as GLB and reimported in Blender. |

Reported setup includes model imports after the probe starts. Full process wall time, including interpreter and initial imports, was 23.94 s for MapAnything and 94.11 s for Hunyuan. Output quality is specific to this simple shape. MapAnything recovered a foreground cloud with material scale error. Use known cameras or scale control before treating it as geographic geometry. Hunyuan retained the stepped cab, chassis and wheel silhouettes. The unseen side has rippling near the wheels and the mesh fuses the vehicle into one component. It needs retopology or decimation, independent wheels, UVs, material assignment and collision authoring for driving. No texture-generation claim follows from the shape test.

### Reproduce

With the weights staged under the local data root, use the following independent environments. Source revisions and files are recorded in model-assets.json. Use CPython 3.11, uv venv and uv pip install -r against the corresponding requirements file. Install MapAnything from the pinned local checkout with --no-deps -e. Cache the pinned DINOv2 source in models/torch/hub/facebookresearch_dinov2_main. The full MapAnything checkpoint includes its trained encoder. Hunyuan uses its source checkout directly. Install the Blender app and run commands from products/simulation/gaming-simulation.

```sh
D="$HOME/Library/Application Support/SherpAI/Gaming Simulation"
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/model_inputs.py
HF_HUB_OFFLINE=1 TORCH_HOME="$D/models/torch" /usr/bin/sandbox-exec -f tests/offline.sb "$D/envs/map/bin/python" scripts/model_probe.py map
HF_HUB_OFFLINE=1 PYTHONPATH="$D/sources/Hunyuan3D-2" "$D/envs/hunyuan/bin/python" scripts/model_probe.py hunyuan
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python scripts/inspect_shape.py
```

Per-model JSON metrics, local PLY, GLB and two inspection renders are retained under model-tests. No separate VAE, alternate weight format, cloud service or UniRig weights were required.

# Cinematic Real Estate

Use **Camera moves** after selecting a building. Drag, zoom, press Escape on the scene or select **Stop camera** to interrupt a move. Inside, **Interior walkthrough** follows the same collision rules as manual movement. Floor, furniture and room examples are simulated. **Interior** holds provider tours, imagery and videos. **Studio** appears for photos licensed for adaptation. The original and generated preview can be compared there.

## Media contract

The existing schema v1 import remains backward compatible. On an authorized media record set `allowVisualization` to true only if the provider permits local generation and export from **all** eligible photos on that record. Eligible inputs are gallery photos with kind `photo` and non-panoramic room photos, including documented units. Floor plans, panoramas and concepts are excluded. Use unique source filenames and keep the source and license current. Unit `floor` is an optional short string for the provider tour menu. The optional `videos` array accepts up to eight provider recordings with a caption, kind `exterior` or `interior` and a direct MP4 or WebM path under `/real-estate-media/`. Never supply synthetic video as a provider recording.

Source assets in Next's public directory are public by URL. Only use assets cleared for that distribution. Keep all generated files outside that directory. Local inference is opt-in. Search, mapping, tours and editing the simulation work without any model.

## Worker setup

Run Next on a trusted local machine with one Node process. Set the following server-only variables before starting it. Use absolute paths. No inference request downloads weights. Avoid running other heavy workloads during inference.

* `ESTATE_RENDER_SCRIPT` points to [render.py](../../data-pipeline/real-estate/render.py). The default resolves from apps/web in a source checkout. The worker loads the existing [depth utilities](../../data-pipeline/depth-anything3.py) by relative path.
* `ESTATE_DEPTH_PYTHON` points to a Python 3.11 environment with PyTorch, torchvision, imageio-ffmpeg, OpenCV, NumPy, Pillow and [Depth Anything 3](https://github.com/ByteDance-Seed/Depth-Anything-3) installed. The tested DA3 revision was `3d835ec1a5802d64a8b8b15f817a1ab54809bfe4`. Cache [DA3-BASE](https://huggingface.co/depth-anything/DA3-BASE) with `hf download depth-anything/DA3-BASE` under the server user's Hugging Face home. BASE has Apache 2.0 terms. Other checkpoints can differ.
* `ESTATE_WAN_PYTHON` points to a separate Python 3.11 environment with the [Wan dependencies](../../data-pipeline/real-estate/requirements-wan.txt). Set `ESTATE_WAN_WEIGHTS` to the complete local [Wan 2.2 TI2V 5B Diffusers snapshot](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers) directory. The [upstream repository](https://github.com/Wan-Video/Wan2.2) uses Apache 2.0. To enable this experimental backend, include `wan` in `ESTATE_APPROVED_MODELS`. The application requires at least 23 GiB of physical memory and configured weights. This check cannot guarantee free accelerator memory. On Metal, the worker encodes text on CPU, unloads UMT5, memory maps the transformer and transfers weights layer by layer and moves video decoding back to CPU. The PyTorch Metal allocator is capped at 28% of the recommended working set. CPU memory and mapped files are additional. Even a preview can take many minutes. Jobs time out at 30 minutes. Start with Preview and two seconds.

**Auto** prefers DA3 for small movements. A single estimated inverse-depth map drives a bounded camera translation. The map and the optional PLY use relative depth. A flat facade, mirrors, glass and occluded surfaces can all distort. Warm, winter, golden and night looks in this mode adjust color only. Separate overlapping views can be processed with the existing offline depth utility. The viewer never automatically combines unrelated rooms into one point cloud.

For staging, sofa placement or renovation, Auto chooses the first configured diffusion backend in order of Wan, LTX-2.3, LTX-2.5 and Hunyuan. Camera and layout instructions are prompts for these models. Review openings, floor lines, furniture and all structural changes against the original. The video bears a permanent concept label. Export does not grant new distribution rights.

## Optional local ComfyUI adapter

The [official Comfy MCP server](https://github.com/Comfy-Org/comfy-mcp) wraps Comfy CLI. Use a dedicated local instance with reviewed, offline-only API-format workflows and model unloading between jobs. Never install graphs or custom nodes from property records. The adapter pins the target to loopback port 8188, disables spending confirmation and calls only run_workflow, job and fetch_outputs. ComfyUI can keep its own output and history. Configure retention separately.

Use `ESTATE_MCP_PYTHON` with mcp 2.3.0, imageio-ffmpeg, OpenCV, NumPy and Pillow. Set `ESTATE_COMFY_MCP` to the absolute comfy-mcp binary with comfy beside it, `ESTATE_COMFY_INPUT` to the local ComfyUI input folder and `ESTATE_WORKFLOWS` to a private directory. Explicitly list reviewed model IDs in `ESTATE_APPROVED_MODELS`, comma separated. No such approval or checkpoint is bundled.

Supply one graph named after each approved ID with a .json extension. Use literal string values `$photo`, `$prompt`, `$width`, `$height`, `$frames` and `$fps` for the image filename, positive text conditioning, dimensions, frame count and rate. The adapter substitutes typed values and requires one MP4. Graphs must return the requested dimensions and at least the requested frames minus one. Configure the correct checkpoint, encoder, VAE, guidance and sampling within the local graph. A lightweight workflow interface does not prove a model fits in memory.

| ID | Review before enabling |
| --- | --- |
| ltx23 | [LTX-2.3](https://huggingface.co/Lightricks/LTX-2.3), [LTX-2 license](https://github.com/Lightricks/LTX-2/blob/main/LICENSE-2) and [Unsloth distilled Q4 conversion](https://huggingface.co/unsloth/LTX-2.3-GGUF/blob/main/distilled/ltx-2.3-22b-distilled-Q4_K_M.gguf). The 14.3 GB quantized file alone excludes encoder, decoder, working memory and the web app. |
| ltx25 | [LTX-2.5](https://huggingface.co/Lightricks/LTX-2.5) and [LTX-2.x license](https://github.com/Lightricks/LTX-2/blob/main/LICENSE-2_x). Both LTX licenses include a USD 10 million annual revenue threshold. Check entity scope, attribution, transfer and use terms. |
| hunyuan | [HunyuanVideo 1.5](https://huggingface.co/tencent/HunyuanVideo-1.5) documents NVIDIA CUDA and 14 GB minimum GPU memory with offloading. The [Tencent agreement](https://huggingface.co/tencent/HunyuanVideo-1.5/blob/main/LICENSE) excludes the EU, UK and South Korea, including output restrictions. Review territory and redistribution before any use. |

## API and tests

The signed-in endpoint `/api/real-estate/visualizations` lists configured models on GET. POST an exact property ID, eligible photo path and enumerated settings from [the studio](../../apps/web/src/features/real-estate/studio.tsx). Poll GET with the returned id, DELETE with that id to cancel, or request asset video, depth or cloud after success. Jobs are scoped to the account. Reads recheck media permission. Writes require same-origin requests. The service admits one inference process, returns 429 for a different concurrent job and coalesces identical jobs. The last eight jobs are kept in memory by account, property, source bytes and settings. Restart after changing models or workflows. Scratch files are removed on normal termination. Serverless hosts and multiple replicas are unsupported.

Run `python data-pipeline/real-estate/test_workflow.py` in the MCP environment to test typed graph substitution, approval and temporary input cleanup with a simulated graph executor. Run `python data-pipeline/real-estate/test_render.py` in the depth environment to exercise projection, color restrictions and MP4 decoding without model weights. For the map and service contract run `npm run test:e2e -- tests/real-estate/ --workers=1` after a production build with the usual isolated test account. See [measurements](TEST_REPORT.md).

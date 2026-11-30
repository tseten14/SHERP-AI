# Hardware compatibility

Machine used for the checks below: Apple M5 Pro, 24 GB unified memory, macOS, PyTorch MPS, no CUDA. System `python3` is 3.14 and cannot install DA3. Model runs use Python 3.11.

| Workload | Result on this Mac |
| --- | --- |
| RealWorld WebGL2 | Runs. Downtown chase held 120 fps in the HUD during the 2026-11-30 session. |
| SAM 3 street classes | MPS, float32. One 384 px run took 19.01 s. |
| DA3-BASE | MPS. Main Street forward pass 0.35 s after load. Output is relative depth, about 0.24 to 4.24. |
| TripoSR | MPS through `abstract3d`. Official chair: load 86.1 s, inference 1.35 s, mesh 23.7 s, texture 21.1 s. GPU allocation 1.68 GB. Texture coverage from the photo was 0.26. |
| Florence-2-base-ft | MPS with Transformers 4.46.3. First load 26.5 s. Later caption 0.44 s, detection 2.08 s, OCR 0.26 s. GPU allocation 933 MB. Transformers 5 raises `AttributeError` on `forced_bos_token_id`. |
| DINOv3 Satellite | Not run. The checkpoint returned HTTP 403 for the existing account. |
| CUDA stacks, TRELLIS.2, VGGT | Not installed. Do not add them on this machine. |

Memory rule: one heavy model process at a time. The live page does not import torch. CPU is the fallback only when MPS is unavailable. Florence already needs its own Transformers pin, so it stays in `.venv-florence2`.

# Known limitations

- The central ground photo is one NAIP crop. Street-level blur is that image stretched across the coverage box, plus shading.
- DA3-BASE depth on Main Street is relative. It is not metres and it has no verified camera heading.
- The two Commons frames are too far apart to fuse. KartaView image bytes were not retrieved.
- Florence OCR on that photo returned `ONLYSTARBUCKS COFFEE`. Detection included 13 walking shoes among 50 boxes. Those are uncalibrated outputs, not a map inventory.
- TripoSR background removal used the package's `rembg`, not SAM 3. Most of the chair texture was synthesized.
- DINOv3 Satellite is gated. This account is not on the authorized list.
- Production analysis iframes other than NDC have no public URL in the companion config, so those workspaces fail on the hosted site when opened without a local companion.
- `docs/ARCHITECTURE.md` describes planned Stage 2 tables and a shared MapLibre depth buffer. RealWorld uses its own WebGL2 context. Treat the stage tables as design, not as shipped schema, until a migration shows them.
- `pycolmap` in the DA3 venv can abort on a second OpenMP runtime. COLMAP export is lazy for that reason.
- Model caches, venvs, and `public/realworld/da3-pilot/` are local. A fresh clone does not contain the Florence notes or the diagnostic images.

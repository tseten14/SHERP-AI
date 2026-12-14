# Simulation data limits and pilot observations

The offline model results below describe a single research run. Use the [simulation guide](../REALWORLD_SIMULATION.md) for supported controls and current setup.

- Central Ann Arbor uses two 2024 NAIP crops. Ground imagery has limited detail close to the street, even when combined with procedural surfaces.
- DA3-BASE depth on Main Street is relative. It is not metres and it has no verified camera heading.
- The two Commons frames are too far apart to fuse. KartaView image bytes were not retrieved.
- Florence OCR on that photo returned `ONLYSTARBUCKS COFFEE`. Detection included 13 walking shoes among 50 boxes. Those are uncalibrated outputs, not a map inventory.
- TripoSR background removal used the package's `rembg`, not SAM 3. Most of the chair texture was synthesized.
- DINOv3 Satellite is gated. This account is not on the authorized list.
- Hosted companion frames need reachable deployment URLs. NDC has a published default on Vercel. Check the [companion registry](../../apps/web/src/lib/companion-apps.ts) for overrides.
- `docs/archive/simulation/ARCHITECTURE.md` describes planned Stage 2 tables and a shared MapLibre depth buffer. RealWorld uses its own WebGL2 context. Treat the stage tables as design, not as shipped schema, until a migration shows them.
- `pycolmap` in the DA3 venv can abort on a second OpenMP runtime. COLMAP export is lazy for that reason.
- Model caches, venvs, and `public/realworld/da3-pilot/` are local. A fresh clone does not contain the Florence notes or the diagnostic images.

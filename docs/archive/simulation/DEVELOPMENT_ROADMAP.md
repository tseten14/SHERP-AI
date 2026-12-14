# Development roadmap

Order matches the product priority: keep the sim working, then make the street look right, then connect checked AI outputs. Do not add a foundation model in the next session.

## Now

1. Stability. Keep Car, Truck, drone keys, Explore Map 2D, and the existing companions behaving as they do today.
2. Ground. Tune asphalt scale, sidewalk joints, and curb contact on the shared terrain grid. Compare screenshots on one downtown chase before and after.
3. Streaming. The 2× drive already showed a 1 s frame while the next window loaded. Shorten that hitch without dropping the previous ground early.

## After the street reads clearly

4. Keep provenance labels on every reconstruction view: mapped, estimated, illustrative, or simulated.
5. Add a small schema for offline JSON so Florence, SAM, and DA3 caches share source, device, seconds, and `verified: false`.
6. Ask for Hugging Face access to DINOv3 before any satellite-embedding code.
7. Generate a TripoSR asset only from an isolated, licensed object photo. Keep it out of the physics scene.

## Not scheduled

Citywide reconstruction, TRELLIS.2, VGGT, Cesium, and a second simulation page. Public embeds for A2, CV Scan, ThermalPredict, Traffic GeoAI, and Autonomy Roadmate need their own deployments and frame-ancestors. NDC already has a public URL.

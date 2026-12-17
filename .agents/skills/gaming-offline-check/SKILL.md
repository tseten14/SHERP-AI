---
name: gaming-offline-check
description: Verify SherpAI Gaming Simulation's macOS Metal launcher and bounded local chunk streaming after runtime, storage or launcher changes.
---
Work in products/simulation/gaming-simulation. Use the dedicated local game-data directory recorded in README.md. Invoke the network-denied test through the real game-only SherpAI entry point. The existing full development server can be left running.

Run the acceptance command in README.md. Require the native Metal device, local texture, audio playback, more distinct chunks loaded than simultaneously resident, external connection denial and a successful localhost launch. Read the reported median and p95 wall-clock frame intervals alongside the fixture dimensions. Keep browser and native timings separate because their renderers and scenes differ.

Use the synthetic fixture until the user approves the Ann Arbor world. Keep test outputs and checkpoints outside Git.

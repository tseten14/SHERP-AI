// Tseten Sherpa — World Simulation
import * as THREE from 'three';

// Keep the fixed light slots (no shader recompilation at dusk), but don't evaluate
// a physical BRDF for lamps that are off or fragments outside their light radius.
// Three r160 normally evaluates RE_Direct even when directLight.visible is false.
// Source: three.js/r160/src/renderers/shaders/ShaderChunk/lights_fragment_begin.glsl.js
export function optimizeLighting() {
  const key = 'lights_fragment_begin';
  if (THREE.ShaderChunk[key].includes('owLightDelta')) return;
  let chunk = THREE.ShaderChunk[key];
  for (const kind of ['point', 'spot']) {
    const name = `${kind}Light`;
    const pattern = new RegExp(`(${name} = ${kind}Lights\\[ i \\];)([\\s\\S]*?)(RE_Direct\\([^;]+;)`);
    chunk = chunk.replace(pattern, (_, assign, body, direct) => `${assign} {
      vec3 owLightDelta = ${name}.position - geometryPosition;
      if (any(greaterThan(${name}.color, vec3(0.0))) &&
          (${name}.distance <= 0.0 || dot(owLightDelta, owLightDelta) < ${name}.distance * ${name}.distance)) {
        ${body}
        if (directLight.visible) { ${direct} }
      }
    }
    `);
  }
  THREE.ShaderChunk[key] = chunk;
}

// Adjust only the 3D drawing buffer. DOM labels/HUD stay at native resolution;
// models, textures, shadows and the simulation keep their full settings.
export class RenderQuality {
  constructor(renderer, mobile = false) {
    this.renderer = renderer;
    this.mobile = mobile;
    this.mode = 'auto';
    try { if (localStorage.getItem('openworld.quality') === 'native') this.mode = 'native'; } catch { /* private mode */ }
    this.stats = { fps: 0, pixelRatio: 1, targetFPS: 60, limited: false };
    this.resize(true);
  }

  resetTiming() {
    this.frames = this.time = this.fast = this.slow = 0;
    this.cooldown = 0.5;
    this.stats.limited = false;
  }

  resize(initial = false) {
    this.maxRatio = Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.minRatio = Math.min(0.75, this.maxRatio);
    const start = Math.max(this.minRatio, Math.min(this.maxRatio, 1.5, Math.sqrt(2400000 / (innerWidth * innerHeight))));
    this.setRatio(this.mode === 'native' ? this.maxRatio : initial ? start : Math.min(this.renderer.getPixelRatio(), this.maxRatio));
    this.resetTiming();
  }

  setMode(mode) {
    this.mode = mode === 'native' ? 'native' : 'auto';
    try { localStorage.setItem('openworld.quality', this.mode); } catch { /* private mode */ }
    this.resize(true);
  }

  setRatio(ratio) {
    ratio = Math.max(this.minRatio, Math.min(this.maxRatio, ratio));
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 0.01) this.renderer.setPixelRatio(ratio);
    this.stats.pixelRatio = this.renderer.getPixelRatio();
  }

  update(seconds, active) {
    if (!active || seconds > 1.5) { this.resetTiming(); return; }
    if (!(seconds > 0)) return;
    if ((this.cooldown -= seconds) > 0) return;
    this.frames++;
    this.time += seconds;
    if (this.time < 0.5) return;
    const fps = this.frames / this.time;
    this.stats.fps = fps;
    this.frames = this.time = 0;
    if (this.mode !== 'auto') return;
    const ratio = this.renderer.getPixelRatio();
    const target = this.stats.targetFPS;
    // Two consecutive slow windows filter out isolated upload stalls. Allow
    // recovery even at the minimum ratio on displays capped at 60 Hz.
    this.slow = fps < target * 0.9 ? this.slow + 1 : 0;
    this.fast = fps >= target * 0.97 ? this.fast + 1 : 0;
    if (this.slow >= 2 && ratio > this.minRatio + 0.01) {
      this.setRatio(ratio - (fps < target * 0.7 ? 0.25 : 0.125));
      this.resetTiming();
    } else if (this.fast >= 20 && ratio < this.maxRatio - 0.01) {
      this.setRatio(ratio + 0.125);
      this.resetTiming();
    }
    this.stats.limited = this.slow >= 2 && ratio <= this.minRatio + 0.01;
  }
}

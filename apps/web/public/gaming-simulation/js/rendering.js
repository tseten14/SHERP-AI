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

// Match only known CPU rasterizers. A hidden or unavailable driver name
// should leave the regular graphics settings alone.
export function isSoftwareRenderer(gl) {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    return /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(name);
  } catch { return false; }
}

// Adapt only the 3D drawing buffer. DOM labels and the HUD stay at native resolution.
export class RenderQuality {
  constructor(renderer, mobile = false, software = false) {
    this.renderer = renderer;
    this.mobile = mobile;
    this.software = software;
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
    const native = Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    const softwareAuto = this.software && this.mode === 'auto';
    this.maxRatio = softwareAuto ? Math.min(0.75, native) : native;
    this.minRatio = Math.min(softwareAuto ? 0.5 : 0.75, this.maxRatio);
    // Start CPU rendering at the floor so a slow first draw cannot stall
    // controls before the estimator has enough frames to choose a scale.
    const start = softwareAuto ? this.minRatio : Math.min(1.5, Math.sqrt(2400000 / (innerWidth * innerHeight)));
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

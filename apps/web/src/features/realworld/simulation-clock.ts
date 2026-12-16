/** Advance in fixed 60 Hz ticks. The leftover fraction drives render interpolation. */
export class SimulationClock {
  readonly step = 1 / 60;
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(elapsed: number, tick: (step: number) => void, rate = 1) {
    // Keep catch-up work bounded so a slow frame cannot trigger a second stall.
    // Cap wall time before scaling. At 30 FPS an 8× frame needs 16 ordinary
    // ticks. Scaling the step itself skips collision and signal transitions.
    const scale = Number.isFinite(rate) ? Math.max(0, Math.min(8, rate)) : 1;
    if (Number.isFinite(elapsed))
      this.remainder += Math.min(12 * this.step, Math.max(0, elapsed)) * scale;
    const count = Math.floor((this.remainder + 1e-10) / this.step);
    for (let i = 0; i < count; i++) tick(this.step);
    this.remainder = Math.max(0, this.remainder - count * this.step);
    return this.remainder / this.step;
  }
}

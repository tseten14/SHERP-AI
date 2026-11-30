/** Advance dynamics in SI seconds; interpolation uses the unconsumed fraction. */
export class SimulationClock {
  readonly step = 1 / 60;
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(elapsed: number, tick: (step: number) => void) {
    // Cap catch-up after a debugger stop or a multi-second GPU stall.
    if (Number.isFinite(elapsed))
      this.remainder += Math.min(0.5, Math.max(0, elapsed));
    const count = Math.floor((this.remainder + 1e-10) / this.step);
    for (let i = 0; i < count; i++) tick(this.step);
    this.remainder = Math.max(0, this.remainder - count * this.step);
    return this.remainder / this.step;
  }
}

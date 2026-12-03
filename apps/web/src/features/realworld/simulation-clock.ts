/** Advance dynamics in SI seconds; interpolation uses the unconsumed fraction. */
export class SimulationClock {
  readonly step = 1 / 60;
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(elapsed: number, tick: (step: number) => void) {
    // Keep catch-up work bounded so a slow frame cannot trigger a second stall.
    if (Number.isFinite(elapsed))
      this.remainder += Math.min(12 * this.step, Math.max(0, elapsed));
    const count = Math.floor((this.remainder + 1e-10) / this.step);
    for (let i = 0; i < count; i++) tick(this.step);
    this.remainder = Math.max(0, this.remainder - count * this.step);
    return this.remainder / this.step;
  }
}

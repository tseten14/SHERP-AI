const stepSeconds = 1 / 30;

export const defaultTuning = {
  acceleration: 3.2,
  braking: 6.5,
  steerRate: 1.85,
  cameraLag: 290,
};

export type VehicleTuning = typeof defaultTuning;

export type VehicleCommand = {
  throttle: number;
  steering: number;
  brake: boolean;
  limit: number;
  signal: number;
};

export class FixedClock {
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(seconds: number, rate: number, tick: (step: number) => void) {
    // Cap wall-clock gaps before applying playback speed so returning to a tab cannot replay a long pause.
    this.remainder += Math.max(0, Math.min(0.12, seconds)) * rate;
    while (this.remainder + 1e-9 >= stepSeconds) {
      tick(stepSeconds);
      this.remainder -= stepSeconds;
    }
    return Math.max(0, this.remainder / stepSeconds);
  }
}



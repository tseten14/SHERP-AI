import type { VehicleMotion } from "./motion";

export const driveRates = [1, 2, 4, 8] as const;
export const stepSeconds = 1 / 30;

export const defaultTuning = {
  acceleration: 3.2,
  braking: 6.5,
  steerRate: 1.85,
  cameraLag: 290,
};

export type VehicleTuning = typeof defaultTuning;

function approach(value: number, target: number, amount: number) {
  return value + Math.max(-amount, Math.min(amount, target - value));
}

export class FixedClock {
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(seconds: number, rate: number, tick: (step: number) => void) {
    this.remainder += Math.max(0, Math.min(0.12, seconds)) * rate;
    while (this.remainder + 1e-9 >= stepSeconds) {
      tick(stepSeconds);
      this.remainder -= stepSeconds;
    }
    return Math.max(0, this.remainder / stepSeconds);
  }
}

export function updateVehicle(
  state: VehicleMotion,
  dt: number,
  input: {
    throttle: number;
    steering: number;
    brake: boolean;
    limit: number;
    signal: number;
  },
  tuning: VehicleTuning,
): VehicleMotion {
  const reverse = input.throttle < 0;
  const changingDirection =
    (reverse && state.speed > 0) || (input.throttle > 0 && state.speed < 0);
  const braking = input.brake || changingDirection;
  const target = braking
    ? 0
    : reverse
      ? -3.6
      : Math.max(0, input.throttle) * input.limit;
  const rate = braking
    ? tuning.braking
    : !input.throttle
      ? 1.8
      : Math.abs(target) < Math.abs(state.speed)
        ? Math.min(3.8, tuning.braking)
        : tuning.acceleration;
  const speed = approach(state.speed, target, rate * dt);
  const maxSteer = 0.53 / (1 + Math.abs(speed) * 0.036);
  return {
    speed,
    acceleration: (speed - state.speed) / dt,
    steering: approach(
      state.steering,
      maxSteer * input.steering,
      tuning.steerRate * dt,
    ),
    travel: state.travel + (state.speed + speed) * 0.5 * dt,
    time: state.time + dt,
    signal: input.signal,
    braking: braking && (Math.abs(state.speed) > 0.05 || input.brake),
  };
}

export function mixMotion(
  a: VehicleMotion,
  b: VehicleMotion,
  alpha: number,
): VehicleMotion {
  const mix = (from: number, to: number) => from + (to - from) * alpha;
  return {
    speed: mix(a.speed, b.speed),
    acceleration: mix(a.acceleration, b.acceleration),
    steering: mix(a.steering, b.steering),
    travel: mix(a.travel, b.travel),
    time: mix(a.time, b.time),
    signal: b.signal,
    braking: b.braking,
  };
}

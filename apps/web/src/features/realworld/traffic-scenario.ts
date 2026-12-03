import { sedan, type PlayerProfile } from "./player-vehicle";

/** A scripted stop on the calculated route centerline. Distances are in metres, times in seconds. */
export function leadStopScenario(
  length: number,
  seconds: number,
  vehicle: PlayerProfile = sedan,
) {
  if (
    !Number.isFinite(length) ||
    !Number.isFinite(seconds) ||
    length < 60 ||
    seconds <= 0
  )
    return null;
  const truck = vehicle.trailer !== null;
  const speed = Math.min(truck ? 8 : 12, length / seconds);
  const initialGap = Math.min(30, length * 0.2);
  const stopGap = truck ? 12 : 9; // Center-to-center spacing along the route.
  const responseDelay = (initialGap - stopGap) / speed;
  const brakeTime = truck
    ? speed / (vehicle.brakes / 3)
    : Math.min(3, speed / 2, (length * 0.12) / speed);
  const holdTime = responseDelay + 4;
  const brakeAt = (length * 0.32) / speed;
  const duration = length / speed + brakeTime + holdTime;

  function motion(t: number, startBraking: number) {
    const elapsed = t - startBraking;
    if (elapsed <= 0) return { distance: speed * t, speed, phase: "Cruising" };
    const brakeDistance = (speed * brakeTime) / 2;
    const start = speed * startBraking;
    if (elapsed < brakeTime) {
      const fraction = elapsed / brakeTime;
      return {
        distance: start + speed * elapsed * (1 - fraction / 2),
        speed: speed * (1 - fraction),
        phase: "Braking",
      };
    }
    const accelerating = elapsed - brakeTime - holdTime;
    if (accelerating <= 0)
      return { distance: start + brakeDistance, speed: 0, phase: "Stopped" };
    if (accelerating < brakeTime) {
      const velocity = (speed * accelerating) / brakeTime;
      return {
        distance: start + brakeDistance + (velocity * accelerating) / 2,
        speed: velocity,
        phase: "Accelerating",
      };
    }
    return {
      distance: speed * (t - holdTime - brakeTime),
      speed,
      phase: "Cruising",
    };
  }

  function at(time: number) {
    const t = Math.max(0, Math.min(duration, time));
    const ego = motion(t, brakeAt + responseDelay);
    const lead = motion(t, brakeAt);
    const leadMetres = initialGap + lead.distance;
    return {
      progress: t >= duration ? 1 : ego.distance / length,
      speed: t >= duration ? 0 : ego.speed,
      leadProgress: leadMetres < length ? leadMetres / length : null,
      leadPhase: leadMetres < length ? lead.phase : "Left route",
      gap: leadMetres < length ? leadMetres - ego.distance : null,
    };
  }
  return { duration, at };
}

import { angleDelta } from "./drive-model";
import type { Journey, sample, Turn } from "./routes";

export const chaseCamera = {
  pitch: 66,
  zoom: 19,
  anticipationMeters: 150,
  fullApproachMeters: 35,
  approachPitchReduction: 12,
  approachZoomReduction: 0.68,
  leadScreenFraction: 0.33,
  approachLeadIncrease: 0.1,
  exitHeadingWeight: 0.16,
  headingDampingMs: 290,
  framingDampingMs: 360,
  maxHeadingStep: 3.5,
} as const;

export function turnDirection(turn?: Turn) {
  if (
    turn &&
    /\b(left|right)\b/i.test(turn.instruction) &&
    /^(turn|bear|keep|make|take)\b/i.test(turn.instruction)
  ) {
    return /\bleft\b/i.test(turn.instruction) ? "left" : "right";
  }
}

export function chaseFrame(
  route: Journey,
  pose: ReturnType<typeof sample>,
  pitch: number,
  zoom: number,
) {
  const upcoming = route.turns[pose.next];
  const distance = upcoming
    ? route.offsets[upcoming.begin_shape_index] - pose.d
    : Infinity;
  const { anticipationMeters, fullApproachMeters } = chaseCamera;
  const t = turnDirection(upcoming)
    ? Math.max(
        0,
        Math.min(
          1,
          (anticipationMeters - distance) /
            (anticipationMeters - fullApproachMeters),
        ),
      )
    : 0;
  const approach = t * t * (3 - 2 * t);
  return {
    heading:
      pose.bearing +
      (Number.isFinite(upcoming?.bearing_after)
        ? angleDelta(pose.bearing, upcoming.bearing_after!) *
          approach *
          chaseCamera.exitHeadingWeight
        : 0),
    pitch: pitch - approach * chaseCamera.approachPitchReduction,
    zoom: zoom - approach * chaseCamera.approachZoomReduction,
    lead:
      chaseCamera.leadScreenFraction +
      approach * chaseCamera.approachLeadIncrease,
  };
}

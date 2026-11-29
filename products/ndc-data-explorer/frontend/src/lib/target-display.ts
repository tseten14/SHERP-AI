/** Short labels shared by the board and its detail popup. */
import type { NDCTarget } from "@/data/uganda-ndc-data";

const titles: Record<string, string> = {
  t0: "Cut national emissions", t1: "Cut land-use emissions", t2: "Restore forest cover",
  t9: "Restore wetlands", t4: "Limit energy emissions", t3: "Expand power generation",
  t10: "Increase electricity access", t5: "Limit transport emissions", t6: "Limit waste emissions",
  t7: "Limit industrial emissions", t8: "Expand climate-smart farming",
};
export const targetTitle = (target: NDCTarget) => titles[target.id] ?? target.targetText;
export function displayTargetValue(target: NDCTarget, value: number) {
  const number = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (target.unit === "MtCO₂e") return `${number} million tonnes`;
  if (target.unit.startsWith("%")) return `${number}%`;
  return `${number} ${target.unit}`;
}

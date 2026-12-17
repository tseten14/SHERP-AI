export const roadGroups = {
  Arterials: "#145dda",
  Local: "#008478",
  Service: "#8343ad",
  Other: "#715047",
};

export function roadGroup(highway: string): keyof typeof roadGroups {
  if (/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(highway)) return "Arterials";
  if (["residential", "unclassified", "living_street"].includes(highway)) return "Local";
  if (highway === "service") return "Service";
  return "Other";
}

import { normalizeUsername } from "./accounts.mjs";

export function canOperateMapping(username: string) {
  const operators = [
    process.env.SHERPAI_GATE_USER,
    ...(process.env.SHERPAI_MAPPING_OPERATORS ?? "").split(","),
  ]
    .map(normalizeUsername)
    .filter(Boolean);
  return operators.includes(username);
}

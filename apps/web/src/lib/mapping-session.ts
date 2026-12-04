import { cookies } from "next/headers";
import { canOperateMapping } from "./mapping-access";
import { GATE_COOKIE, parseGateSession } from "./site-gate.mjs";

export async function mappingOperatorSession() {
  const jar = await cookies();
  const session = await parseGateSession(jar.get(GATE_COOKIE)?.value);
  return Boolean(session && canOperateMapping(session.username));
}

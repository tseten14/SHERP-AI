import { listenForWorkspaceCenter } from "../../../../../packages/map/src/workspace-center";

const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parentOrigin() {
  const configured = import.meta.env["VITE_SHERPAI_PARENT_ORIGIN"];
  if (configured) {
    try {
      const origin = new URL(configured);
      if (["http:", "https:"].includes(origin.protocol) && configured === origin.origin)
        return origin.origin;
    } catch {
      /* Ignore invalid configuration. */
    }
  }
  if (loopback.has(window.location.hostname) && document.referrer) {
    try {
      const parent = new URL(document.referrer);
      if (["http:", "https:"].includes(parent.protocol) && loopback.has(parent.hostname))
        return parent.origin;
    } catch {
      /* No verified local parent. */
    }
  }
  return undefined;
}

export function onWorkspaceCenter(apply: (lat: number, lon: number) => void) {
  return listenForWorkspaceCenter(apply, parentOrigin());
}

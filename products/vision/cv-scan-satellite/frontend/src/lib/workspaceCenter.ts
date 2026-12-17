import { listenForWorkspaceCenter as subscribe } from "../../../../../../packages/map/src/workspace-center";

export function listenForWorkspaceCenter(apply: (lat: number, lon: number) => void) {
  return subscribe(apply, import.meta.env.VITE_SHERPAI_PARENT_ORIGIN);
}

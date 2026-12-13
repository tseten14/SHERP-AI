import { ScenePreparation } from "./scene-preparation";
import { useEffectEvent, useEffect, useState, useRef } from "react";
import { OfflineNetwork } from "./offline-network";

const endpoint = "/api/realworld/offline";
const cacheName = "sherpai-driving-streets-v1";
type Manifest = {
  sha256: string;
  bytes: number;
  streets: number;
  archiveBytes: number;
  source: string;
};
async function verify(data: ArrayBuffer, manifest: Manifest) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== manifest.sha256 || data.byteLength !== manifest.bytes)
    throw Error("Street checksum mismatch. Prepare again.");
  const rows = JSON.parse(new TextDecoder().decode(data));
  if (rows.length !== manifest.streets)
    throw Error("Incomplete streets. Prepare again.");
  return new OfflineNetwork(rows);
}

export function OfflinePack({
  offline,
  prepared,
  change,
}: {
  offline: boolean;
  prepared: boolean;
  change: (network?: OfflineNetwork) => void;
}) {
  const [manifest, setManifest] = useState<Manifest>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  async function prepare(reopen: boolean) {
    const controller = new AbortController();
    pending.current?.abort();
    pending.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setStatus("Checking local city archive…");
    try {
      const response = await fetch(endpoint, { signal, cache: "no-store" });
      if (!response.ok)
        throw Error(
          "Local archive unavailable. Use the laptop server with the bundled map.",
        );
      const m: Manifest = await response.json();
      signal.throwIfAborted();
      setManifest(m);
      const cache = await caches.open(cacheName);
      const key = endpoint + "?revision=" + m.sha256;
      const saved = await cache.match(key);
      if (reopen && !saved)
        throw Error(
          "Local streets missing. Prepare again or return to Online.",
        );
      if (!saved && !manifest) {
        setStatus(
          "Coverage 42.205–42.345° N, 83.645–83.835° W. Uses the map and assets on this laptop. Keep the local server running.",
        );
        return;
      }
      if (!saved) {
        const { quota, usage } = await navigator.storage.estimate();
        if (quota && quota - (usage ?? 0) < m.bytes * 2)
          throw Error(
            "Free space for two copies of the street download, then retry.",
          );
      }
      setStatus(
        saved ? "Checking saved streets…" : "Downloading local streets…",
      );
      const payload = saved ?? (await fetch(endpoint + "?streets", { signal }));
      if (!payload.ok) throw Error("Street download failed. Retry.");
      const data = await payload.arrayBuffer();
      signal.throwIfAborted();
      setStatus("Verifying and connecting streets…");
      const graph = await verify(data, m).catch(async (error) => {
        if (saved) await cache.delete(key);
        throw error;
      });
      signal.throwIfAborted();
      if (!saved) await cache.put(key, new Response(data));
      signal.throwIfAborted();
      change(graph);
      setStatus("");
    } catch (error) {
      if (!signal.aborted)
        setStatus(
          error instanceof Error
            ? error.message
            : "Preparation failed. Retry or use Online.",
        );
    } finally {
      if (pending.current === controller) setBusy(false);
    }
  }
  const reopen = useEffectEvent(() => void prepare(true));
  useEffect(() => {
    const id = offline ? window.setTimeout(reopen, 0) : undefined;
    return () => {
      window.clearTimeout(id);
      pending.current?.abort();
    };
  }, [offline]);
  return (
    <div
      className={
        offline || manifest || status || busy ? "rw-pack" : "rw-pack rw-compact"
      }
    >
      <strong>{offline ? "Ann Arbor Offline" : "Online"}</strong>
      {offline && (
        <small>
          {prepared ? "Prepared scenes · disk streaming" : "Local streaming"} ·
          car routes only. Central terrain, flat elsewhere. No live transit.
        </small>
      )}
      {manifest && (
        <small>
          {(manifest.bytes / 1e6).toFixed(1)} MB streets ·{" "}
          {(manifest.archiveBytes / 1e6).toFixed(1)} MB local map ·{" "}
          {manifest.source}
        </small>
      )}
      {offline && !busy && !status && <ScenePreparation prepared={prepared} />}
      {status && <small role="status">{status}</small>}
      {busy ? (
        <button
          type="button"
          onClick={() => {
            pending.current?.abort();
            setStatus("Cancelled");
            setBusy(false);
          }}
        >
          Cancel
        </button>
      ) : (
        (!offline || status) && (
          <button type="button" onClick={() => void prepare(false)}>
            {manifest ? "Prepare local streets" : "Ann Arbor Offline"}
          </button>
        )
      )}
      {offline && (
        <button type="button" onClick={() => change()}>
          Return to Online
        </button>
      )}
    </div>
  );
}

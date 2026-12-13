import { useEffect, useEffectEvent, useState } from "react";
import { OfflineNetwork, type Street } from "./offline-network";

const endpoint = "/api/realworld/offline";
const cacheName = "sherpai-driving-streets-v1";
type Manifest = { sha256: string; bytes: number; streets: number };

async function verify(data: ArrayBuffer, manifest: Manifest) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (hex !== manifest.sha256 || data.byteLength !== manifest.bytes)
    throw Error("Street checksum mismatch.");
  const rows = JSON.parse(new TextDecoder().decode(data)) as Street[];
  if (rows.length !== manifest.streets)
    throw Error("Incomplete offline streets.");
  return new OfflineNetwork(rows);
}

async function loadNetwork(signal: AbortSignal) {
  const response = await fetch(endpoint, { signal });
  if (!response.ok)
    throw Error("Offline streets are unavailable on this server.");
  const manifest: Manifest = await response.json();
  const cache = await caches.open(cacheName).catch(() => undefined);
  const key = endpoint + "?revision=" + manifest.sha256;
  const saved = await cache?.match(key);
  if (saved) {
    try {
      return await verify(await saved.arrayBuffer(), manifest);
    } catch {
      await cache?.delete(key);
    }
  }
  const streets = await fetch(endpoint + "?streets", { signal });
  if (!streets.ok) throw Error("Could not load Ann Arbor offline streets.");
  const bytes = await streets.arrayBuffer();
  const network = await verify(bytes, manifest);
  await cache?.put(key, new Response(bytes)).catch(() => {});
  return network;
}

export function OfflinePack({
  offline,
  select,
  change,
}: {
  offline: boolean;
  select: (offline: boolean) => void;
  change: (network: OfflineNetwork) => void;
}) {
  const [retry, setRetry] = useState(0);
  const [problem, setProblem] = useState("");
  const connect = useEffectEvent(change);
  useEffect(() => {
    if (!offline) return;
    const request = new AbortController();
    void loadNetwork(request.signal).then(
      (network) => {
        if (!request.signal.aborted) connect(network);
      },
      (error) => {
        if (!request.signal.aborted)
          setProblem(
            error instanceof Error
              ? error.message
              : "Unable to load offline streets.",
          );
      },
    );
    return () => request.abort();
  }, [offline, retry]);
  return (
    <div className="rw-pack">
      <button
        type="button"
        aria-pressed={!offline}
        onClick={() => select(false)}
      >
        Online
      </button>
      <button
        type="button"
        aria-pressed={offline}
        onClick={() => {
          if (!offline) select(true);
          else if (problem) {
            setProblem("");
            setRetry((previous) => previous + 1);
          }
        }}
      >
        Ann Arbor Offline
      </button>
      {problem && (
        <small role="status">
          {problem} Select Ann Arbor Offline to retry.
        </small>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  activate,
  cells,
  cellCenter,
  hasPreparedIndex,
  type stage,
} from "./city-scenes";
import type { WorldMessage } from "./world.worker";

export function ScenePreparation({ prepared }: { prepared: boolean }) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => {
    if (prepared) return;
    let active = true;
    hasPreparedIndex()
      .then((found) => {
        if (active && !task.current && found) setComplete(true);
      })
      .catch(() => {
        /* Preparation will report storage failures. */
      });
    return () => {
      active = false;
    };
  }, [prepared]);
  useEffect(() => () => task.current?.abort(), []);
  function switchMode(on: boolean) {
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("scenes", "local");
    else url.searchParams.delete("scenes");
    window.location.assign(url);
  }
  async function build() {
    const request = new AbortController();
    task.current = request;
    const signal = request.signal;
    setBusy(true);
    setComplete(false);
    let worker: Worker | undefined;
    try {
      const rows: Awaited<ReturnType<typeof stage>>[] = [];
      let bytes = 0;
      worker = new Worker(new URL("./world.worker.ts", import.meta.url));
      for (let id = 0; id < cells; id++) {
        signal.throwIfAborted();
        if (id % 10 === 0) {
          const { quota, usage } = await navigator.storage.estimate();
          if (quota && quota - (usage ?? 0) < 256e6)
            throw Error(
              "Less than 256 MB free in browser storage. Free space and resume.",
            );
        }
        setStatus(
          `Area ${id + 1} of ${cells} · ${Math.round(bytes / 1e6)} MB geometry`,
        );
        const w = worker;
        const index = await new Promise<Awaited<ReturnType<typeof stage>>>(
          (resolve, reject) => {
            const cancel = () =>
              reject(
                Error("Preparation stopped. Resume to reuse verified areas."),
              );
            if (signal.aborted) return cancel();
            signal.addEventListener("abort", cancel, { once: true });
            w.onerror = () =>
              reject(Error("Scene worker stopped. Resume to retry."));
            w.onmessage = ({ data }: MessageEvent<WorldMessage>) => {
              if ("progress" in data) return;
              signal.removeEventListener("abort", cancel);
              if ("staged" in data) resolve(data.staged);
              else
                reject(
                  Error(
                    "error" in data ? data.error : "Unexpected scene response.",
                  ),
                );
            };
            w.postMessage({
              offline: true,
              bake: true,
              id,
              center: cellCenter(id),
              radius: 1000,
            });
          },
        );
        rows.push(index);
        bytes += index.size;
      }
      signal.throwIfAborted();
      await activate(rows);
      setStatus(
        `${cells} local areas · ${Math.round(bytes / 1e6)} MB geometry · ${rows.filter((r) => r.truncated).length} areas at the detail cap. GPU uploads continue while driving.`,
      );
      setComplete(true);
    } catch (error) {
      setStatus(
        error instanceof Error && error.message
          ? error.message
          : "Unable to prepare. Check browser storage and resume in a persistent profile.",
      );
    } finally {
      worker?.terminate();
      setBusy(false);
    }
  }
  return (
    <>
      {prepared ? (
        <button onClick={() => switchMode(false)}>Use local streaming</button>
      ) : (
        <>
          <small>
            Optional city scenes · about 3.1 GB on disk in Chromium. Allow extra
            space. Streams from disk while driving.
          </small>
          {busy ? (
            <button onClick={() => task.current?.abort()}>
              Cancel preparation
            </button>
          ) : (
            <>
              {complete && (
                <button onClick={() => switchMode(true)}>
                  Use prepared scenes
                </button>
              )}
              <button onClick={() => void build()}>
                {complete
                  ? "Verify and repair city scenes"
                  : "Prepare or resume city scenes"}
              </button>
            </>
          )}
        </>
      )}
      {status && <small role="status">{status}</small>}
    </>
  );
}

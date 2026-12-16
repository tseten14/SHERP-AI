// Browser I/O stays on the gated, same-origin launcher. No world data,
// executable or saved profile is loaded into the browser.
type Command =
  | ["key", string, boolean]
  | ["pointer", number, number, -1 | 0 | 1]
  | ["mute", boolean]
  | ["pause" | "blur" | "exit"];

export function attachPlayer(
  canvas: HTMLCanvasElement,
  path: string,
  token: string,
  ready: () => void,
  disconnected: () => void,
  rejected: () => void,
) {
  const abort = new AbortController();
  const { signal } = abort;
  function post(commands?: Command[]) {
    return fetch(path, {
      method: "POST",
      signal,
      cache: "no-store",
      redirect: "error",
      headers: {
        Accept: "application/json",
        "X-Game-Token": token,
        "X-Game-Action": commands ? "input" : "frames",
        ...(commands && { "X-Game-Input": JSON.stringify(commands) }),
      },
    });
  }

  function lost() {
    if (!signal.aborted) {
      abort.abort();
      disconnected();
    }
  }

  const context = canvas.getContext("2d", { alpha: false })!;
  let latest: Blob | undefined;
  let decoding = false;
  let painted = 0;
  // A slow display skips superseded frames. Never queue a city drive in RAM.
  async function paint() {
    decoding = true;
    while (latest && !signal.aborted) {
      const frame = latest;
      latest = undefined;
      const bitmap = await createImageBitmap(frame);
      try {
        if (signal.aborted) return;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        // Count only successful canvas submissions. The decoder can skip packets.
        painted++;
        if (painted === 1) ready();
      } finally {
        bitmap.close();
      }
    }
    decoding = false;
  }

  async function receive() {
    const response = await post();
    if (response.status === 401 || response.status === 403) {
      if (!signal.aborted) rejected();
      return;
    }
    if (
      !response.ok ||
      !response.body ||
      response.headers.get("content-type") !== "application/octet-stream"
    )
      return lost();
    const reader = response.body.getReader();
    const header = new Uint8Array(4);
    let packet = header;
    let offset = 0;
    // Each JPEG follows a four-byte big-endian payload length. A read can
    // split the length itself or deliver multiple frames, so retain the offset.
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) return lost();
      for (let index = 0; index < value.length;) {
        const count = Math.min(value.length - index, packet.length - offset);
        packet.set(value.subarray(index, index + count), offset);
        offset += count;
        index += count;
        if (offset !== packet.length) continue;
        offset = 0;
        if (packet === header) {
          const size = new DataView(header.buffer).getUint32(0);
          if (size < 4 || size > 4 * 1024 * 1024) return lost();
          packet = new Uint8Array(size);
        } else {
          latest = new Blob([packet], { type: "image/jpeg" });
          packet = header;
          if (!decoding) void paint().catch(lost);
        }
      }
    }
  }
  void receive().catch(lost);

  // Deliver key transitions serially. Collapse pointer motion while the
  // previous request is in flight, never drop a key-up behind a mouse move.
  const pending: Command[] = [];
  let sending = false;
  async function flush() {
    sending = true;
    while (pending.length && !signal.aborted) {
      const response = await post(pending.splice(0, 32));
      if (!response.ok) return lost();
    }
    sending = false;
  }
  function send(command: Command) {
    if (signal.aborted) return;
    const last = pending.at(-1);
    if (
      command[0] === "pointer" &&
      command[3] === -1 &&
      last?.[0] === "pointer" &&
      last[3] === -1
    )
      pending.pop();
    if (command[0] === "exit") pending.length = 0;
    if (pending.length >= 96) return lost();
    pending.push(command);
    if (!sending) void flush().catch(lost);
  }

  const held = new Set<string>();
  function blur() {
    held.clear();
    send(["blur"]);
  }
  function keyboard(event: KeyboardEvent) {
    const down = event.type === "keydown";
    if (down && (event.altKey || event.ctrlKey || event.metaKey)) return;
    if (down && document.activeElement !== canvas && event.code !== "Escape")
      return;
    if (
      !/^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Escape|Enter|Space|ShiftLeft|Backspace|Bracket(Left|Right)|F1|F3)$/.test(
        event.code,
      )
    )
      return;
    event.preventDefault();
    if (event.repeat || held.has(event.code) === down) return;
    if (down) held.add(event.code);
    else held.delete(event.code);
    send(["key", event.code, down]);
  }

  function pointer(event: PointerEvent) {
    if (event.type !== "pointermove" && event.button !== 0) return;
    const bounds = canvas.getBoundingClientRect();
    const x = Math.floor(
      ((event.clientX - bounds.left) * canvas.width) / bounds.width,
    );
    const y = Math.floor(
      ((event.clientY - bounds.top) * canvas.height) / bounds.height,
    );
    if (event.type === "pointerdown") {
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(event.pointerId);
    }
    send([
      "pointer",
      Math.min(1279, Math.max(0, x)),
      Math.min(719, Math.max(0, y)),
      event.type === "pointermove" ? -1 : event.type === "pointerdown" ? 1 : 0,
    ]);
  }

  window.addEventListener("keydown", keyboard, { signal });
  window.addEventListener("keyup", keyboard, { signal });
  window.addEventListener("blur", blur, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) blur();
    },
    { signal },
  );
  canvas.addEventListener("pointermove", pointer, { signal });
  canvas.addEventListener("pointerup", pointer, { signal });
  canvas.addEventListener("pointerdown", pointer, { signal });
  canvas.addEventListener("pointercancel", blur, { signal });
  return {
    send,
    close: () => abort.abort(),
    get frames() {
      return painted;
    },
  };
}

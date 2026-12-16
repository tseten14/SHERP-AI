import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";

const code =
  /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Escape|Enter|Tab|Space|ShiftLeft|Backspace|Bracket(Left|Right)|F1|F3)$/;

function validCommand(command) {
  if (!Array.isArray(command)) return false;
  const [kind, a, b, c] = command;
  switch (kind) {
    case "key":
      return (
        command.length === 3 &&
        typeof a === "string" &&
        code.test(a) &&
        typeof b === "boolean"
      );
    case "pointer":
      return (
        command.length === 4 &&
        Number.isInteger(a) &&
        a >= 0 &&
        a < 1280 &&
        Number.isInteger(b) &&
        b >= 0 &&
        b < 720 &&
        [-1, 0, 1].includes(c)
      );
    case "mute":
      return command.length === 2 && typeof a === "boolean";
    case "blur":
    case "pause":
    case "exit":
      return command.length === 1;
    default:
      return false;
  }
}

function parseInput(raw) {
  if (!raw || raw.length > 2048) return;
  try {
    const commands = JSON.parse(raw);
    if (
      Array.isArray(commands) &&
      commands.length &&
      commands.length <= 32 &&
      commands.every(validCommand)
    )
      return commands;
  } catch {
    // Malformed input never reaches the native process.
  }
}

// The browser only speaks to the existing gated HTTP route. A separate
// one-use secret identifies Godot on this private, short-lived loopback port.
export async function openPlayer({ token, theme }, forceStop) {
  const secret = Buffer.from(randomBytes(32).toString("hex"));
  const pending = new Set();
  let native,
    viewer,
    muted = false,
    closing = false,
    queued = "";
  let deadline;

  function send(commands) {
    const line = JSON.stringify(commands) + "\n";
    if (native) native.write(line);
    else queued += line;
  }

  function end() {
    if (closing) return;
    closing = true;
    clearTimeout(deadline);
    if (native && !native.destroyed) send([["exit"]]);
    deadline = setTimeout(forceStop, 2500).unref();
  }

  const server = createServer((socket) => {
    pending.add(socket);
    socket.setNoDelay(true);
    socket.setTimeout(2500, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      pending.delete(socket);
      if (socket === native) end();
    });
    // read(n) handles fragmented headers and several frames per TCP packet.
    let header;
    socket.on("readable", () => {
      if (closing || socket.destroyed) return;
      if (socket !== native) {
        const proof = socket.read(secret.length);
        if (!proof) return;
        if (native || !timingSafeEqual(proof, secret)) return socket.destroy();
        pending.delete(socket);
        server.close();
        for (const other of pending) other.destroy();
        native = socket;
        native.setTimeout(0);
        if (queued) native.write(queued);
        queued = "";
      }
      while (true) {
        header ??= socket.read(4);
        if (!header) return;
        const length = header.readUInt32BE();
        if (length < 4 || length > 4 * 1024 * 1024) return socket.destroy();
        const jpeg = socket.read(length);
        if (!jpeg) return;
        if (
          jpeg.readUInt16BE() !== 0xffd8 ||
          jpeg.readUInt16BE(length - 2) !== 0xffd9
        )
          return socket.destroy();
        // Never queue obsolete images behind a slow or backgrounded tab.
        // Dropping a whole frame keeps subsequent reads aligned.
        if (viewer && !viewer.destroyed && !viewer.writableNeedDrain) {
          viewer.write(header);
          viewer.write(jpeg);
        }
        header = undefined;
      }
    });
  });
  server.maxConnections = 8;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.on("error", end);
  // Covers an abandoned launch, including a lost response carrying the token.
  deadline = setTimeout(end, 8000).unref();

  return {
    get muted() {
      return muted;
    },
    env: {
      SHERPAI_GAME_PORT: String(server.address().port),
      SHERPAI_GAME_SECRET: secret.toString(),
      SHERPAI_GAME_THEME: theme,
    },
    authorize(candidate) {
      return (
        !closing &&
        typeof candidate === "string" &&
        /^[a-f0-9]{64}$/.test(candidate) &&
        timingSafeEqual(Buffer.from(candidate), Buffer.from(token))
      );
    },
    input(raw) {
      const commands = parseInput(raw);
      if (!commands) return 400;
      if (commands.some(([kind]) => kind === "exit")) end();
      else if ((native?.writableLength ?? queued.length) > 16384) return 429;
      else {
        for (const [action, value] of commands) {
          if (action === "mute") muted = value;
        }
        send(commands);
      }
      return 204;
    },
    frames(response) {
      clearTimeout(deadline);
      viewer?.end();
      viewer = response;
      response.once("close", () => {
        if (viewer !== response || closing) return;
        viewer = undefined;
        send([["blur"]]);
        deadline = setTimeout(end, 8000).unref();
      });
      response.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store, no-transform",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
      });
      response.flushHeaders();
    },
    close() {
      closing = true;
      clearTimeout(deadline);
      if (server.listening) server.close();
      for (const socket of pending) socket.destroy();
      native?.destroy();
      viewer?.end();
    },
  };
}

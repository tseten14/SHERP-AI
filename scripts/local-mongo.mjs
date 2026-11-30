import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

// A second workspace may share the Homebrew dbpath with the first. Discover
// the socket held by its lock owner without opening or modifying the database.
export async function existingMongoSocket(data, canConnect) {
  try {
    const pid = (await readFile(join(data, "mongod.lock"), "utf8")).trim();
    if (!/^[1-9]\d*$/.test(pid)) return null;
    const { stdout } = await run("lsof", ["-a", "-p", pid, "-U", "-Fn"], {
      timeout: 3000,
    });
    const sockets = new Set(
      stdout
        .split("\n")
        .filter((line) =>
          /^n\/(?:private\/)?tmp\/sherpai-[\w-]+\/mongo\.sock$/.test(line),
        )
        .map((line) => line.slice(1)),
    );
    for (const path of sockets) {
      const parent = await stat(dirname(path));
      if (
        parent.uid === process.getuid() &&
        !(parent.mode & 0o077) &&
        (await canConnect({ path }))
      )
        return path;
    }
  } catch {
    // An absent lock or a stopped owner is normal on first launch.
  }
  return null;
}

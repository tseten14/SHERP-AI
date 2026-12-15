import "server-only";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  lstat,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  type Job,
  type Model,
  inputs,
} from "@/features/real-estate/visualization";
import { imports } from "./imports";

const env = process.env;
// Local executables live outside the web bundle. Never trace the host environment.
const script = () =>
  resolve(
    /*turbopackIgnore: true*/ env.ESTATE_RENDER_SCRIPT ||
      "../../data-pipeline/real-estate/render.py",
  );
function python(model: Model) {
  return (
    (model === "depth"
      ? env.ESTATE_DEPTH_PYTHON
      : model === "wan"
        ? env.ESTATE_WAN_PYTHON
        : env.ESTATE_MCP_PYTHON) || ""
  );
}
const file = (p: string | undefined) => !!p && isAbsolute(p) && existsSync(p);
export function available() {
  const result: Model[] = [];
  if (env.VERCEL || !file(script())) return result;
  if (file(python("depth"))) result.push("depth");
  if (
    env.ESTATE_APPROVED_MODELS?.split(",").includes("wan") &&
    totalmem() >= 23 * 2 ** 30 &&
    file(python("wan")) &&
    file(env.ESTATE_WAN_WEIGHTS) &&
    [
      "model_index.json",
      "transformer/diffusion_pytorch_model.safetensors.index.json",
      "text_encoder/model.safetensors.index.json",
      "vae/diffusion_pytorch_model.safetensors",
    ].every((name) => existsSync(join(env.ESTATE_WAN_WEIGHTS!, name)))
  )
    result.push("wan");
  if (
    file(python("ltx23")) &&
    file(env.ESTATE_WORKFLOWS) &&
    file(env.ESTATE_COMFY_INPUT) &&
    file(env.ESTATE_COMFY_MCP)
  ) {
    for (const model of ["ltx23", "ltx25", "hunyuan"] as const) {
      const config = join(env.ESTATE_WORKFLOWS!, model + ".json");
      if (
        env.ESTATE_APPROVED_MODELS?.split(",").includes(model) &&
        file(config)
      )
        result.push(model);
    }
  }
  return result;
}
type RenderSpec = {
  model: Model;
  motion: string;
  look: string;
  seconds: number;
  aspect: string;
  quality: string;
};
type RecordJob = {
  owner: string;
  property: string;
  photo: string;
  key: string;
  job: Job;
  stop: AbortController;
  video?: Buffer;
  depth?: Buffer;
  cloud?: Buffer;
};
const jobs = new Map<string, RecordJob>();
let busy = false;

export async function allowed(property: string, photo: string) {
  const media = (await imports()).media.get(property);
  return !!media && inputs(media).some((p) => p.url === photo);
}
export async function lookup(id: string, owner: string) {
  const record = jobs.get(id);
  if (record?.owner === owner && (await allowed(record.property, record.photo)))
    return record;
}
async function asset(dir: string, name: string) {
  const path = join(dir, name);
  if ((await stat(path)).size > 12 * 1024 * 1024)
    throw Error("Output too large");
  return readFile(path);
}
async function run(record: RecordJob, bytes: Buffer, spec: RenderSpec) {
  const { job, stop } = record;
  const dir = await mkdtemp(join(tmpdir(), "estate-render-"));
  try {
    const path = join(dir, "source");
    await writeFile(path, bytes, { mode: 0o600 });
    stop.signal.throwIfAborted();
    await new Promise<void>((done, fail) => {
      const child = spawn(
        /*turbopackIgnore: true*/ python(spec.model),
        [script(), JSON.stringify(spec), path, dir],
        {
          stdio: ["ignore", "pipe", "pipe"],
          env: {
            NODE_ENV: env.NODE_ENV,
            ...Object.fromEntries(
              Object.entries(env).filter(([key]) =>
                /^(PATH|HOME|TMPDIR|LANG|HF_HOME|ESTATE_.*)$/.test(key),
              ),
            ),
          },
        },
      );
      let force: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => {
        child.kill("SIGTERM");
        force = setTimeout(() => child.kill("SIGKILL"), 10000);
      };
      stop.signal.addEventListener("abort", cancel, { once: true });
      const limit = setTimeout(() => stop.abort(), 30 * 60 * 1000);

      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        if (/^progress \d{1,3}$/.test(line))
          job.progress = Math.min(99, Number(line.split(" ")[1]));
      });
      child.stderr.resume();
      child.once("error", fail);
      child.once("close", (code) => {
        clearTimeout(limit);
        clearTimeout(force);
        stop.signal.removeEventListener("abort", cancel);
        if (code === 0) done();
        else fail(Error("Renderer failed"));
      });
    });
    stop.signal.throwIfAborted();
    if (job.model === "depth") {
      record.depth = await asset(dir, "depth.png");
      record.cloud = await asset(dir, "estimated.ply");
    }
    record.video = await asset(dir, "concept.mp4");
    stop.signal.throwIfAborted();
    job.progress = 100;
    job.state = "ready";
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export async function start(
  owner: string,
  property: string,
  photo: string,
  spec: RenderSpec,
) {
  // Only paths returned by the import validator can reach this function.
  const path = resolve("public", "." + photo);
  const info = await lstat(path);
  if (!info.isFile() || info.size > 16 * 1024 * 1024)
    throw Error("Image unavailable");
  const bytes = await readFile(path);
  const key = createHash("sha256")
    .update(JSON.stringify([owner, property, photo, spec]))
    .update(bytes)
    .digest("hex");
  for (const r of jobs.values()) {
    if (r.key === key && (r.job.state === "ready" || r.job.state === "running"))
      return { ...r.job, cached: r.job.state === "ready" };
  }
  if (busy) return null;
  busy = true;
  const job: Job = {
    id: randomUUID(),
    state: "running",
    progress: 0,
    model: spec.model,
  };
  const record = {
    owner,
    property,
    photo,
    key,
    job,
    stop: new AbortController(),
  };
  // Bounded, process-local cache. Nothing generated goes into public/.
  while (jobs.size >= 8) jobs.delete(jobs.keys().next().value!);
  jobs.set(job.id, record);
  void run(record, bytes, spec)
    .catch(() => {
      job.state = record.stop.signal.aborted ? "cancelled" : "failed";
    })
    .finally(() => {
      busy = false;
    });
  return job;
}

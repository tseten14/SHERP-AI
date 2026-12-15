const $ = (id) => document.getElementById(id);
const video = $("video"),
  canvas = $("overlay"),
  ctx = canvas.getContext("2d");
const pages = new Map();
let path = "",
  source = "",
  job,
  starts = [],
  index = -1,
  shown = 0,
  loading,
  revision = 0;
const show = (id, visible) => ($(id).hidden = !visible);
const text = (id, s) => ($(id).textContent = s);
const check = (id) => $(id).checked;
const percent = (n) => Math.round(100 * n) + "%";
const seconds = (n) => n.toFixed(3) + " s";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function fail(err) {
  text("error", err.message || "Unable to connect to the local service.");
}
async function api(url, method = "GET", data, signal) {
  const headers = { "X-GeoVideo": "1" };
  if (data && !(data instanceof File)) {
    headers["Content-Type"] = "application/json";
    data = JSON.stringify(data);
  }
  const res = await fetch(url, { method, headers, body: data, signal });
  const response = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Error(
      typeof response.detail === "string"
        ? response.detail
        : "Request failed (" +
            res.status +
            "). Check the recording and settings.",
    );
  return response;
}

function metadata() {
  const m = job.metadata;
  $("meta").replaceChildren();
  for (const [key, value] of Object.entries({
    Resolution: m.width + " × " + m.height,
    Codec: m.codec.toUpperCase(),
    Duration: seconds(m.duration),
    "Mean fps": m.fps.toFixed(2),
    Bitrate: m.bitrate ? (m.bitrate / 1000000).toFixed(2) + " Mbps" : "Unknown",
    Rotation: m.rotation + "°",
    Audio: m.audio ? "Present" : "None",
    "Variable timing":
      job.variable_rate == null
        ? "Check during analysis"
        : job.variable_rate
          ? "Detected"
          : "Not observed",
    "Recording location": m.location
      ? m.location.lat +
        ", " +
        m.location.lon +
        " (file tag, uncertainty unknown)"
      : "Unavailable",
  })) {
    const pair = document.createElement("div");
    for (const [tag, val] of [
      ["dt", key],
      ["dd", value],
    ]) {
      const el = document.createElement(tag);
      el.textContent = val;
      pair.append(el);
    }
    $("meta").append(pair);
  }
  show("gps", !!m.location);
  show("details", true);
}
function busy(active, message = "") {
  show("progress", active);
  text("state", message);
  $("settings").disabled = active;
  $("run").disabled = active || !path;
  document.querySelector("progress").removeAttribute("value");
}

async function upload(file) {
  if (!file || loading || path) return;
  text("error", "");
  const ext = file.name.split(".").pop().toLowerCase();
  if (!file.name.includes(".") || !["mov", "mp4", "m4v"].includes(ext))
    return fail(Error("Choose an MP4, M4V or MOV recording."));
  loading = new AbortController();
  busy(true, "Uploading and checking the recording…");
  $("browse").disabled = true;
  try {
    job = await api("/videos?ext=" + ext, "POST", file, loading.signal);
    path = "/videos/" + job.key;
    source = URL.createObjectURL(file);
    text("name", file.name);
    show("drop", false);
    for (const id of ["viewer", "transport", "remove"]) show(id, true);
    metadata();
    mode(false);
  } catch (err) {
    if (err.name !== "AbortError") fail(err);
  } finally {
    loading = null;
    busy(false);
    $("browse").disabled = false;
    $("file").value = "";
  }
}
$("browse").onclick = () => $("file").click();
$("file").onchange = (e) => upload(e.target.files[0]);
$("drop").ondragover = (e) => {
  e.preventDefault();
  $("drop").classList.add("drag");
};
$("drop").ondragleave = () => $("drop").classList.remove("drag");
$("drop").ondrop = (e) => {
  e.preventDefault();
  $("drop").classList.remove("drag");
  upload(e.dataTransfer.files[0]);
};
$("threshold").oninput = () => text("score", $("threshold").value + "%");

function mode(review) {
  if (!review && video.src === source) return;
  const time = video.currentTime || 0;
  video.pause();
  text("error", "");
  pending++;
  $("original").setAttribute("aria-pressed", String(!review));
  $("review").setAttribute("aria-pressed", String(review));
  show("layers", review);
  show("overlay", review);
  if (review) {
    index = -1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  $("prev").disabled = $("next").disabled = !review;
  video.onloadedmetadata = () => {
    video.currentTime = Math.min(time, video.duration);
    sync(video.currentTime);
  };
  video.src = review ? path + "/files/review.mp4" : source;
}
video.onerror = () =>
  fail(
    Error(
      $("layers").hidden
        ? "This browser cannot preview the original codec. Analyze it to create an H.264 copy."
        : "Review video unavailable. Check the service and retention period.",
    ),
  );
$("original").onclick = () => mode(false);
$("review").onclick = () => mode(true);

$("config").onsubmit = async (e) => {
  e.preventDefault();
  const options = {
    provider: $("model").value,
    confidence: +$("threshold").value / 100,
    retention: +$("retention").value,
    objects: check("objectsOn"),
  };
  for (const key of [
    "lanes",
    "surface",
    "faces",
    "vehicles",
    "plates",
    "location",
  ])
    options[key] = check(key);
  const generation = ++revision;
  busy(true, "Queuing analysis…");
  text("error", "");
  $("review").disabled = true;
  pages.clear();
  index = -1;
  pending++;
  $("category").options.length = 1;
  starts = [];
  try {
    job = await api(path, "POST", options);
    while (
      generation === revision &&
      ["queued", "processing"].includes(job.status)
    ) {
      text(
        "state",
        job.status === "queued"
          ? "Queued"
          : job.frames +
              " frames of ~" +
              job.metadata.frames +
              " · " +
              seconds(job.video_time) +
              " · " +
              job.fps.toFixed(1) +
              " fps · " +
              job.elapsed.toFixed(1) +
              " s elapsed · CPU",
      );
      if (job.status === "processing")
        document.querySelector("progress").value = Math.min(
          0.999,
          job.video_time / job.metadata.duration,
        );
      await wait(450);
      if (generation !== revision) return;
      job = await api(path);
    }
    if (generation !== revision) return;
    if (job.status === "complete") await complete();
    else if (job.status === "failed") fail(Error(job.error));
    else text("error", "Analysis cancelled. Change settings or retry.");
  } catch (err) {
    fail(err);
  } finally {
    if (generation === revision) busy(false);
  }
};
$("cancel").onclick = async () => {
  try {
    if (loading) loading.abort();
    else await api(path + "/cancel", "POST");
  } catch (err) {
    fail(err);
  }
};
$("remove").onclick = async () => {
  if (!confirm("Delete the local recording, analysis and both video outputs?"))
    return;
  try {
    await api(path, "DELETE");
    revision++;
    URL.revokeObjectURL(source);
    location.reload();
  } catch (err) {
    fail(err);
  }
};
$("again").onclick = () => {
  mode(false);
  show("config", true);
  show("results", false);
  $("review").disabled = true;
  text("run", "Replace analysis");
};

async function complete() {
  starts = await api(path + "/index");
  await page(0);
  metadata();
  const o = job.options;
  $("filter").value = 100 * o.confidence;
  $("category").value = "";
  $("review").disabled = false;
  if (video.src === source) video.pause();
  show("config", false);
  show("results", true);
  text(
    "metrics",
    job.frames +
      " frames in " +
      job.elapsed.toFixed(2) +
      " s · " +
      job.fps.toFixed(1) +
      " fps on CPU · " +
      job.model_version,
  );
  $("mp4").href = path + "/files/annotated.mp4";
  $("json").href = path + "/files/observations.ndjson";
  const privacy = [
    o.faces && "faces",
    o.vehicles && "lower vehicles",
    o.plates && "plates",
  ].filter(Boolean);
  text(
    "policy",
    (privacy.length
      ? "Blur enabled for " + privacy.join(", ") + ". Check for misses."
      : "No blurring enabled.") +
      " " +
      (o.location ? "Data includes location." : "Location omitted.") +
      " Exports use analysis settings. Display filters affect review only. Local files expire " +
      new Date(job.expires * 1000).toLocaleString() +
      ".",
  );
  $("events").replaceChildren();
  text("eventTitle", job.events.length + " review moments");
  for (const [t, events] of job.events) {
    const button = document.createElement("button");
    button.textContent = seconds(t) + " · " + events.join(", ");
    button.onclick = () => seek(t);
    $("events").append(button);
  }
  canvas.width = job.metadata.width;
  canvas.height = job.metadata.height;
  mode(true);
}
function floorIndex(array, t, read = (x) => x) {
  let lo = 0,
    hi = array.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (read(array[mid]) <= t + 0.00001) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}
function page(n) {
  if (!pages.has(n)) {
    const promise = api(path + "/frames/" + n).catch((err) => {
      pages.delete(n);
      throw err;
    });
    pages.set(n, promise);
    if (pages.size > 5) pages.delete(pages.keys().next().value);
  }
  return pages.get(n);
}
function seek(t) {
  video.pause();
  video.currentTime = t;
  sync(t, true);
}
async function step(delta) {
  const target = Math.max(0, Math.min(job.frames - 1, index + delta));
  const rows = await page(Math.floor(target / 120));
  seek(rows[target % 120].timestamp);
}
$("prev").onclick = () => step(-1).catch(fail);
$("next").onclick = () => step(1).catch(fail);
let pending = 0;
async function sync(t, force = false) {
  shown = t;
  text("stamp", seconds(t));
  if ($("layers").hidden || !starts.length) return;
  const token = ++pending;
  try {
    const n = floorIndex(starts, t);
    const rows = await page(n);
    if (token !== pending) return;
    const local = floorIndex(rows, t, (x) => x.timestamp);
    const obs = rows[local];
    if (local >= 90 && n + 1 < starts.length) page(n + 1).catch(fail);
    if (force || index !== obs.frame_index) {
      index = obs.frame_index;
      draw(obs);
    }
  } catch (err) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    fail(err);
  }
}
function present(_, meta) {
  if (!video.paused) sync(meta.mediaTime);
  video.requestVideoFrameCallback(present);
}
if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(present);
else video.ontimeupdate = () => sync(video.currentTime);
video.onseeked = () => sync(video.currentTime, true);
video.onpause = () => sync(video.currentTime, true);
$("layers").oninput = () => sync(shown, true);
function draw(obs) {
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = Math.max(2, w / 420);
  function line(points, color, fill = false) {
    if (!points.length) return;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (fill) ctx.fill();
    else ctx.stroke();
  }
  if (check("area"))
    line(
      obs.surface_candidate,
      "rgba(43,219,200," + +$("alpha").value / 100 + ")",
      true,
    );
  if (check("lines")) {
    for (const side of obs.boundaries) line(side.points, "#ffca59");
    ctx.setLineDash([w / 70, w / 90]);
    line(obs.estimated_center, "white");
    ctx.setLineDash([]);
  }
  const select = $("category");
  for (const d of obs.detections)
    if (![...select.options].some((x) => x.value === d.label))
      select.add(new Option(d.label, d.label));
  const detections = obs.detections.filter(
    (d) =>
      (!select.value || select.value === d.label) &&
      100 * d.confidence >= +$("filter").value,
  );
  text("level", $("filter").value + "%");
  text(
    "count",
    "Frame " + (index + 1) + " · " + detections.length + " visible",
  );
  $("objects").replaceChildren();
  const font = Math.max(11, Math.round(w / 55));
  ctx.font = "600 " + font + "px system-ui";
  for (const d of detections) {
    const [x, y, r, b] = d.box;
    const label =
      d.label +
      (check("ids") ? " #" + d.track : "") +
      " " +
      percent(d.confidence);
    const tag = document.createElement("span");
    tag.textContent =
      label +
      " · " +
      seconds(obs.timestamp - d.first_seen) +
      (d.signal ? " · state unknown" : "");
    $("objects").append(tag);
    if (check("trails")) line(d.trajectory, "#ffca59");
    if (!check("boxes")) continue;
    ctx.strokeStyle = "#6eece7";
    ctx.strokeRect(x, y, r - x, b - y);
    const tw = ctx.measureText(label).width + 10,
      tx = Math.max(0, Math.min(w - tw, x)),
      ty = Math.max(font + 6, y);
    ctx.fillStyle = "#142b3e";
    ctx.fillRect(tx, ty - font - 6, tw, font + 6);
    ctx.fillStyle = "#fff";
    ctx.fillText(label, tx + 5, ty - 4);
  }
  const paint = obs.boundaries
    .map((l) => l.side + " " + l.marking + " marking " + percent(l.confidence))
    .join(", ");
  text(
    "scene",
    obs.lighting.join(", ") +
      " · " +
      (paint || "No visible boundaries reported") +
      (obs.surface_candidate.length ? " · Surface candidate" : "") +
      (obs.events.length ? " · " + obs.events.join(", ") : ""),
  );
}

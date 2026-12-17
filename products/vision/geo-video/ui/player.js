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
    Size: sizeLabel(m.bytes),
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
  show("gps", !!m.location || !!$("telemetry").files.length);
  show("details", true);
}
function busy(active, message = "") {
  show("progress", active);
  text("stageName", "");
  text("state", message);
  $("settings").disabled = active;
  $("run").disabled = active || !path;
  document.querySelector("progress").removeAttribute("value");
}

async function upload(file, sample) {
  if ((!file && !sample) || loading || path) return;
  text("error", "");
  loading = new AbortController();
  busy(
    true,
    sample
      ? "Loading the sample video…"
      : "Uploading and checking the recording…",
  );
  $("browse").disabled = $("useSample").disabled = true;
  try {
    if (sample) {
      const response = await fetch("/samples/" + sample.file, {
        signal: loading.signal,
      });
      if (!response.ok)
        throw Error(
          "The sample video could not be loaded. Try again or choose a recording.",
        );
      const data = await response.blob();
      file = new File([data], sample.file, { type: "video/mp4" });
      text("state", "Checking the sample video…");
    }
    if (!file.size || file.size > limit)
      throw Error("Choose a nonempty video up to " + sizeLabel(limit));
    const ext = file.name.split(".").pop().toLowerCase();
    if (!file.name.includes(".") || !["mov", "mp4", "m4v"].includes(ext))
      throw Error("Choose an MP4, M4V or MOV recording.");
    job = await api("/videos?ext=" + ext, "POST", file, loading.signal);
    path = "/videos/" + job.key;
    source = URL.createObjectURL(file);
    show("welcome", false);
    text("name", sample?.title ?? file.name);
    if (sample) {
      $("sampleAuthor").href = sample.source;
      text("sampleAuthor", sample.author);
      $("sampleLicense").href = sample.licenseUrl;
      text("sampleLicense", sample.license);
    }
    show("sampleCredit", Boolean(sample));
    show("drop", false);
    for (const id of ["viewer", "transport", "remove"]) show(id, true);
    metadata();
    mode(false);
  } catch (err) {
    if (err.name !== "AbortError") fail(err);
  } finally {
    loading = null;
    busy(false);
    $("browse").disabled = $("useSample").disabled = false;
    $("file").value = "";
  }
}
$("browse").onclick = () => $("file").click();
$("useSample").onclick = async () => {
  const dialog = $("samplePicker"),
    choices = $("sampleChoices");
  dialog.showModal();
  if (choices.childElementCount) return;
  $("useSample").disabled = true;
  text("sampleStatus", "Loading sample videos…");
  try {
    const response = await fetch("/samples/catalog.json");
    if (!response.ok) throw Error("Sample catalog unavailable");
    const samples = await response.json();
    choices.replaceChildren(
      ...samples.map((sample) => {
        const button = document.createElement("button"),
          title = document.createElement("strong"),
          description = document.createElement("small");
        button.type = "button";
        title.textContent = sample.title;
        description.textContent = sample.focus;
        button.append(title, description);
        button.onclick = () => {
          dialog.close();
          upload(null, sample);
        };
        return button;
      }),
    );
    text("sampleStatus", "");
  } catch {
    text(
      "sampleStatus",
      "Could not open the sample library. Close it and try again.",
    );
  } finally {
    $("useSample").disabled = false;
  }
};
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

let sourceUnavailable = false;
function mode(review, time = video.currentTime || 0) {
  single();
  video.pause();
  text("error", "");
  pending++;
  $("original").setAttribute("aria-pressed", String(!review));
  $("review").setAttribute("aria-pressed", String(review));
  show("layers", review);
  show("analysis", job.status === "complete" && !$("results").hidden);
  $("split").disabled = job.status !== "complete" || sourceUnavailable;
  show("overlay", review);
  show("raster", review);
  rasterToken++;
  clearRaster();
  index = -1;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  $("prev").disabled = $("next").disabled = job.status !== "complete";
  // A playable source stays in the same decoder when labels toggle. Only a
  // privacy preview or an unsupported source codec needs the H.264 review copy.
  const useCopy = sourceUnavailable || (review && check("previewBlur"));
  const url = useCopy
    ? new URL(path + "/files/review.mp4", location.href).href
    : source;
  video.muted = review;
  const align = () => {
    video.playbackRate = parseFloat($("rate").value);
    text("duration", seconds(video.duration));
    $("scrub").max = video.duration;
    const target = Math.min(time, video.duration);
    if (Math.abs(video.currentTime - target) > 0.00001 || (useCopy && !target))
      video.currentTime = target;
    sync(target, true);
  };
  if (sourceUnavailable && job.status !== "complete") {
    video.removeAttribute("src");
    video.load();
    return;
  }
  if (video.src === url && video.readyState >= 1) {
    align();
  } else {
    video.onloadedmetadata = align;
    video.src = url;
  }
}
video.onerror = () => {
  if (video.src === source) {
    sourceUnavailable = true;
    $("original").disabled = $("split").disabled = true;
    if (job?.status === "complete" && !$("results").hidden) {
      $("previewBlur").checked = $("previewBlur").disabled = true;
      mode(true, shown);
      return;
    }
    fail(
      Error(
        "This browser cannot preview the original codec. Analyze it to create an H.264 copy.",
      ),
    );
  } else {
    fail(
      Error(
        "Review video unavailable. Check the service and retention period.",
      ),
    );
  }
};
$("previewBlur").onchange = () => {
  const paired = !$("secondary").hidden;
  const compare = !$("peerOverlay").hidden;
  mode(true);
  if (paired) pairView(compare);
};
$("original").onclick = () => mode(false);
$("review").onclick = () => mode(true);

$("config").onsubmit = async (e) => {
  e.preventDefault();
  if ($("model").disabled)
    return fail(Error("Model files are missing or invalid."));
  if (!check("faces") || !check("vehicles")) {
    if (
      !confirm(
        "Reduced blurring can expose private details. Continue with these settings?",
      )
    )
      return;
  }
  const options = {
    mode: $("profile").value,
    groups: [...$("classes").querySelectorAll("input:checked:enabled")].map(
      (e) => e.value,
    ),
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
    "export_labels",
    "export_boxes",
    "export_surface",
    "export_trails",
    "export_lanes",
  ])
    options[key] = check(key);
  const generation = ++revision;
  busy(true, "Queuing analysis…");
  $("cancel").disabled = true;
  text("error", "");
  $("review").disabled = true;
  pages.clear();
  index = -1;
  pending++;
  $("category").options.length = 1;
  starts = [];
  try {
    if ($("calibration").files.length && !cameraValid)
      throw Error("Remove or correct the calibration file.");
    const camera = ["focal_px", "height_m", "pitch_deg"];
    if (camera.some((k) => $(k).value !== "")) {
      if (camera.some((k) => $(k).value === ""))
        throw Error(
          "Complete all three calibration fields or leave them blank.",
        );
      options.camera = {
        ...Object.fromEntries(camera.map((k) => [k, +$(k).value])),
        center_fraction: centerFraction,
      };
    }
    for (const key of ["offset_s", "drift_ppm", "imu_offset_s"])
      options[key] = +$(key).value;
    options.aligned_imu = check("aligned_imu");
    for (const slot of ["telemetry", "imu", "roads"]) {
      const file = $(slot).files[0];
      if (!file) continue;
      if (file.size > 4194304)
        throw Error("Each sensor file must be at most 4 MiB.");
      options[slot] =
        slot === "telemetry" ? file.name.split(".").pop().toLowerCase() : true;
      await api(path + "/sidecars/" + slot, "POST", file);
    }
    if (options.roads && !options.telemetry)
      throw Error("Choose a GPS log for road matching.");
    await dropPeer();
    job = await api(path, "POST", options);
    $("cancel").disabled = false;
    while (
      generation === revision &&
      ["queued", "processing"].includes(job.status)
    ) {
      progressLabel(job);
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
    if (generation === revision) {
      $("cancel").disabled = false;
      busy(false);
    }
  }
};
$("cancel").onclick = async () => {
  try {
    if (loading) loading.abort();
    else await api((comparing || path) + "/cancel", "POST");
  } catch (err) {
    fail(err);
  }
};
$("remove").onclick = async () => {
  if (!confirm("Delete the local recording, analysis and both video outputs?"))
    return;
  try {
    if (comparing) await removeRun(comparing);
    await dropPeer();
    await removeRun(path);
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
  // Frame stepping depends on the completed run's timestamp index.
  $("prev").disabled = $("next").disabled = true;
  pending++;
  show("analysis", false);
  $("split").disabled = true;
  text("run", "Replace analysis");
};

async function complete() {
  pages.clear();
  index = -1;
  starts = await api(path + "/index");
  await loadReport();
  await page(0);
  metadata();
  const o = job.options;
  $("filter").value = 100 * o.confidence;
  $("category").value = "";
  $("review").disabled = false;
  if (video.src === source) video.pause();
  show("config", false);
  show("results", true);
  show("analysis", true);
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
  $("siteFile").href = path + "/files/sites.geojson";
  $("eventFile").href = path + "/files/events.json";
  text(
    "survey",
    job.sites +
      " observation groups · " +
      job.gps_rejected +
      " rejected GPS jumps",
  );
  show("mapLayer", o.provider === "geovision" && o.mode !== "fast");
  $("future").disabled = o.mode === "fast";
  $("ranges").disabled = !o.camera || o.mode === "fast";
  $("cues").disabled = o.mode === "fast";
  $("lines").disabled = !o.lanes;
  $("area").disabled = !o.surface;
  $("mapLayer").value = "";
  $("mapLayer").options[1].disabled = !o.surface;
  text("legend", "");
  const privacy = [
    o.faces && "faces",
    o.vehicles && "lower vehicles",
    o.plates && "plates",
  ].filter(Boolean);
  $("previewBlur").checked =
    sourceUnavailable || (other && check("previewBlur"));
  $("previewBlur").disabled = sourceUnavailable;
  show("previewOption", privacy.length > 0);
  text(
    "policy",
    (privacy.length
      ? "Export blur enabled for " + privacy.join(", ") + ". Check for misses."
      : "No blurring enabled.") +
      " " +
      (o.location ? "Data includes location." : "Location omitted.") +
      " Exports use analysis settings. Display filters affect review only. Local files expire " +
      new Date(job.expires * 1000).toLocaleString() +
      ".",
  );
  $("events").replaceChildren();
  text(
    "eventTitle",
    o.mode === "fast"
      ? "Review cues off"
      : job.events.length +
          (job.events.length === 160 ? "+" : "") +
          " review moments",
  );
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
function page(n, cache = pages, runPath = path) {
  if (!cache.has(n)) {
    const promise = api(runPath + "/frames/" + n).catch((err) => {
      cache.delete(n);
      throw err;
    });
    cache.set(n, promise);
    if (cache.size > 5) cache.delete(cache.keys().next().value);
  }
  return cache.get(n);
}
function seek(t) {
  video.pause();
  video.currentTime = t;
  sync(t, true);
}
async function step(delta) {
  if ($("results").hidden || !starts.length) return;
  const run = job;
  const target = Math.max(0, Math.min(job.frames - 1, index + delta));
  const rows = await page(Math.floor(target / 120));
  if (run === job && !$("results").hidden) seek(rows[target % 120].timestamp);
}
$("prev").onclick = () => step(-1).catch(fail);
$("next").onclick = () => step(1).catch(fail);
let pending = 0;
async function sync(t, force = false) {
  shown = t;
  clockTick(t);
  text("stamp", seconds(t));
  if ($("results").hidden || !starts.length) return;
  const token = ++pending;
  try {
    const n = floorIndex(starts, t);
    const paired = !$("peerOverlay").hidden;
    const [primary, secondary] = await Promise.allSettled([
      page(n),
      paired ? page(n, other.pages, other.path) : null,
    ]);
    if (token !== pending) return;
    if (primary.status === "rejected") throw primary.reason;
    const rows = primary.value;
    const local = floorIndex(rows, t, (x) => x.timestamp);
    const obs = rows[local];
    if (local >= 90 && n + 1 < starts.length) page(n + 1).catch(fail);
    if (force || index !== obs.frame_index) {
      index = obs.frame_index;
      const begin = performance.now();
      draw(obs);
      if (paired && !$("peerOverlay").hidden) {
        const peerRow = secondary.value?.[local];
        if (peerRow?.frame_index === obs.frame_index) {
          drawOverlay($("peerOverlay").getContext("2d"), peerRow, null);
        } else {
          single();
          fail(Error("Comparison frame unavailable. Showing the primary run."));
        }
      }
      inspectFrame(obs);
      lastDrawMs = performance.now() - begin;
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
  const m = obs.measurements || {},
    s = m.telemetry;
  if (!$("layers").hidden) drawRaster(m).catch(fail);
  text(
    "sensors",
    [
      s?.speed_mps != null && s.speed_mps.toFixed(1) + " m/s from log",
      s?.lat != null && "Camera " + s.lat.toFixed(5) + ", " + s.lon.toFixed(5),
      m.match &&
        "Segment " +
          m.match.segment +
          (m.match.ambiguous ? " (uncertain)" : ""),
      s?.ax != null && "ax " + s.ax.toFixed(2) + " m/s²",
      m.visual_offset_lane_widths != null &&
        "Image offset " + m.visual_offset_lane_widths.toFixed(2) + " lanes",
      obs.calibration === "supplied" && "Flat-road estimates only",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  const detections = drawOverlay(ctx, obs, selected);
  visible = detections;
  text("level", $("filter").value + "%");
  text(
    "count",
    "Frame " + (index + 1) + " · " + detections.length + " visible",
  );
  $("objects").replaceChildren();
  for (const d of detections) {
    const tag = document.createElement("button");
    tag.textContent =
      d.label +
      " #" +
      d.track +
      " · " +
      percent(d.confidence) +
      (d.signal ? " · state unknown" : "");
    tag.onclick = () => pick(d.track);
    tag.setAttribute("aria-pressed", String(selected === d.track));
    $("objects").append(tag);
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
      (check("cues") && obs.events.length ? " · " + obs.events.join(", ") : ""),
  );
}

function drawOverlay(ctx, obs, activeTrack) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.globalAlpha = +$("alpha").value / 100;
  ctx.lineWidth = Math.max(2, w / 420);
  function line(points, color, fill = false) {
    if (!points.length) return;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.fillStyle = ctx.strokeStyle = color;
    if (fill) ctx.fill();
    else ctx.stroke();
  }
  if (check("area")) line(obs.surface_candidate, "rgba(43,219,200,.27)", true);
  if (check("lines")) {
    for (const side of obs.boundaries) line(side.points, "#ffca59");
    ctx.setLineDash([w / 70, w / 90]);
    line(obs.estimated_center, "white");
    ctx.setLineDash([]);
  }
  const detections = obs.detections.filter(
    (d) =>
      (check("signals") || d.label !== "traffic light") &&
      (check("signs") || d.label !== "stop sign") &&
      (!$("category").value || $("category").value === d.label) &&
      100 * d.confidence >= +$("filter").value,
  );
  const font = Math.max(11, Math.round(w / 55));
  ctx.font = "600 " + font + "px system-ui";
  const used = [];
  for (const d of detections) {
    const [x, y, r, b] = d.box;
    const label = [
      check("labels") ? d.label : "",
      check("ids") ? "#" + d.track : "",
      check("scores") ? percent(d.confidence) : "",
      check("ranges") && d.range_estimate
        ? "~" + d.range_estimate.longitudinal_m.toFixed(1) + " m"
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (check("future") && d.forecast) {
      const end = d.forecast.center_px;
      ctx.setLineDash([6, 6]);
      line([[(x + r) / 2, (y + b) / 2], end], "#ffc866");
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(
        ...end,
        Math.max(w * 0.012, Math.hypot(...d.forecast.fit_rmse_px)),
        0,
        2 * Math.PI,
      );
      ctx.stroke();
    }
    if (check("trails")) line(d.trajectory, "#ffca59");
    const mask =
      (obs.provider === "sam3" || obs.provider === "sam3.1") &&
      Array.isArray(d.outline) &&
      d.outline.length >= 3;
    ctx.strokeStyle = d.track === activeTrack ? "#ffffff" : colorFor(d.label);
    if (d.confidence < 0.5) ctx.setLineDash([5, 4]);
    if (mask) {
      const hue = ["#3ee0ff", "#7dff6b", "#ff4fd8", "#ffb020", "#4d7cff", "#ffe14a"][
        (d.track || 0) % 6
      ];
      ctx.beginPath();
      for (const [px, py] of d.outline) ctx.lineTo(px, py);
      ctx.closePath();
      const saved = ctx.globalAlpha;
      ctx.globalAlpha = saved * 0.42;
      ctx.fillStyle = hue;
      ctx.fill();
      ctx.globalAlpha = saved;
      ctx.strokeStyle = d.track === activeTrack ? "#ffffff" : hue;
      ctx.lineWidth = Math.max(3, w / 260);
      ctx.stroke();
      ctx.lineWidth = Math.max(2, w / 420);
    } else if (check("boxes")) ctx.strokeRect(x, y, r - x, b - y);
    ctx.setLineDash([]);
    if (!label) continue;
    const tw = ctx.measureText(label).width + 10,
      tx = Math.max(0, Math.min(w - tw, x)),
      ty = Math.max(font + 6, y);
    if (
      d.track !== activeTrack &&
      used.some(
        ([a, c, z]) => Math.abs(c - ty) < font + 5 && tx < a + z && a < tx + tw,
      )
    )
      continue;
    used.push([tx, ty, tw]);
    ctx.fillStyle = "#091726ea";
    ctx.fillRect(tx, ty - font - 6, tw, font + 6);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fillText(label, tx + 5, ty - 4);
  }
  return detections;
}

$("telemetry").onchange = () => {
  if (!$("telemetry").files.length) $("location").checked = false;
  if (job) metadata();
};
let rasterToken = 0;
const layer = $("raster"),
  context = layer.getContext("2d");
function clearRaster() {
  context.clearRect(0, 0, layer.width, layer.height);
}
async function drawRaster(m) {
  const token = ++rasterToken;
  clearRaster();
  const key = $("mapLayer").value;
  text("legend", "");
  if (!key || !m[key]) return;
  const data = Uint8Array.from(atob(m[key]), (c) => c.charCodeAt(0));
  const img = await createImageBitmap(new Blob([data], { type: "image/png" }));
  if (token !== rasterToken) {
    img.close();
    return;
  }
  layer.width = img.width;
  layer.height = img.height;
  context.drawImage(img, 0, 0);
  img.close();
  const rgba = context.getImageData(0, 0, layer.width, layer.height);
  const classes = [
    [0, 0, 0],
    [47, 207, 220],
    [255, 197, 63],
    [255, 133, 153],
    [99, 225, 118],
    [192, 165, 255],
  ];
  const semantic = key === "semantic_png";
  for (let i = 0; i < rgba.data.length; i += 4) {
    const n = rgba.data[i];
    rgba.data.set(semantic ? classes[n] : [n, 115, 255 - n], i);
    rgba.data[i + 3] =
      semantic && n === 0 ? 0 : Math.round(1.1 * +$("alpha").value);
  }
  // Reproject the network grid to the video's aspect ratio before CSS letterboxing.
  const colored = await createImageBitmap(rgba);
  if (token === rasterToken) {
    layer.width = canvas.width;
    layer.height = canvas.height;
    context.imageSmoothingEnabled = !semantic;
    context.drawImage(colored, 0, 0, layer.width, layer.height);
  }
  colored.close();
  if (token !== rasterToken) return;
  text(
    "legend",
    semantic
      ? "Cyan road · Gold vehicles · Pink people · Green vegetation · Violet crosswalks"
      : "Blue to red indicates relative closeness, without metric scale.",
  );
}

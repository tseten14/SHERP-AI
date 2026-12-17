// Session controls are local to this document. Never persist private job URLs.
let limit = 2 * 1024 ** 3,
  cameraValid = true,
  centerFraction = 0.5,
  capabilities,
  summary,
  tracks = [],
  selected = null,
  visible = [],
  current,
  other,
  comparing = "",
  lastDrawMs = 0;
const peer = $("peer");
const sizeLabel = (n) =>
  n >= 1073741824
    ? (n / 1073741824).toFixed(1) + " GiB"
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + " MiB"
      : Math.ceil(n / 1024) + " KiB";
const providerLabels = {
  "open-source": "NanoDet + OpenCV",
  geovision: "SherpAI GeoVision v2",
  yolo: "YOLO11n (COCO)",
  sam3: "SAM 3 (Meta)",
  "sam3.1": "SAM 3.1 (Meta)",
};
function providerName(run) {
  if (run.options.provider !== "geovision")
    return providerLabels[run.options.provider];
  return (
    run.model_version?.match(/SherpAI GeoVision v\d+/)?.[0] ||
    "SherpAI GeoVision"
  );
}
function element(name, value) {
  const node = document.createElement(name);
  node.textContent = value;
  return node;
}
function action(label, call) {
  const b = element("button", label);
  b.onclick = call;
  return b;
}
function colorFor(label) {
  return (
    {
      person: "#ffac95",
      bicycle: "#ffda7d",
      motorcycle: "#ffda7d",
      "stop sign": "#c8b0ff",
      "traffic light": "#c8b0ff",
    }[label] || "#75f3c6"
  );
}
function appearance(dark) {
  document.documentElement.classList.toggle("dark", dark);
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  $("theme").title = label;
  $("theme").setAttribute("aria-label", label);
  if (summary) {
    paintBands(shown, true);
    paintMap();
  }
}
// Only the parent SherpAI window can set an embedded player's theme.
const scheme = matchMedia("(prefers-color-scheme: dark)");
if (window.self !== window.top) {
  document.querySelector("header").hidden = true;
  appearance(scheme.matches);
  window.addEventListener("message", (event) => {
    if (
      event.source === window.parent &&
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(event.origin) &&
      event.data?.type === "sherpai:theme" &&
      typeof event.data.dark === "boolean"
    )
      appearance(event.data.dark);
  });
} else {
  let dark = scheme.matches;
  try {
    const saved = localStorage.getItem("theme");
    if (saved) dark = saved === "dark";
  } catch {
    // Storage may be disabled.
  }
  appearance(dark);
  $("theme").onclick = () => {
    dark = !dark;
    appearance(dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      // Keep the theme for this document.
    }
  };
}
for (const group of [
  "Vehicles",
  "People",
  "Cycles",
  "Motorcycles",
  "Animals",
  "Lights",
  "Stop signs",
]) {
  const label = element("label", group),
    box = document.createElement("input");
  box.type = "checkbox";
  box.checked = true;
  box.value = group.toLowerCase();
  label.prepend(box);
  $("classes").append(label);
}
function updateBlurStatus() {
  const regions = [
    check("faces") && "faces",
    check("vehicles") && "lower vehicle regions",
    check("plates") && "plates",
  ].filter(Boolean);
  text(
    "blurStatus",
    regions.length ? "Blur " + regions.join(", ") : "Blurring off",
  );
}
for (const key of ["faces", "vehicles", "plates"]) {
  $(key).addEventListener("change", updateBlurStatus);
}
updateBlurStatus();

function configuration() {
  if (!capabilities) return;
  const provider = $("model").value;
  const model = capabilities[provider];
  const custom = provider === "geovision";
  $("profile").options[2].disabled = !model.modes.includes("detail");
  if (!model.modes.includes($("profile").value))
    $("profile").value = "balanced";
  const mode = $("profile").value,
    fast = mode === "fast";
  const description = {
    "open-source": "NanoDet with OpenCV lane tracking.",
    geovision: "Fine-tuned YOLO11n with GeoVision lane and road masks.",
    yolo: "Pretrained YOLO11n with OpenCV lane tracking.",
    sam3: "SAM 3 text prompts with OpenCV lane tracking.",
    "sam3.1": "SAM 3.1 video tracker. Masks follow each car, truck, bus and person through the clip.",
  };
  text("capability", description[provider] + " " + model.benchmark);
  text(
    "profileInfo",
    {
      balanced: "Every frame · Tracking, motion and review cues.",
      fast: "Every frame · Skips flow, dense maps and event analysis.",
      detail:
        "Extra center pass for small objects. Kranj car AP50 81.7% on 15 frames. Slower, NanoDet only.",
    }[mode],
  );
  for (const option of $("classes").querySelectorAll("input")) {
    const unsupported = model.unsupported.includes(option.value);
    option.disabled = !check("objectsOn") || unsupported;
    option.parentElement.hidden = unsupported;
  }
  text(
    "taskInfo",
    custom
      ? fast
        ? "Experimental lane and scene estimates."
        : "Includes scene segmentation, relative depth and weather."
      : "Tracks road users, lights and stop signs. Surface is an appearance estimate.",
  );
  text(
    "requirements",
    fast
      ? "Choose Balanced for motion and event candidates."
      : "Visual lane departure needs two boundaries. Tracking enables lamp patterns and predicted paths. Range and conditional TTC require camera calibration. Headway also needs speed. Braking and rapid yaw require aligned IMU samples. Map review requires GPS and location permission.",
  );
}
api("/capabilities")
  .then((c) => {
    capabilities = c;
    limit = c.max_bytes;
    text("limits", "MP4, MOV or M4V · Up to " + sizeLabel(limit) + " · 30 min");
    for (const option of $("model").options)
      option.disabled = !c[option.value]?.available;
    if (!c["open-source"].available) {
      $("model").disabled = true;
      text(
        "capability",
        "Install verified detection and privacy weights with python weights.py, then reload.",
      );
      return;
    }
    configuration();
  })
  .catch(fail);
for (const key of ["model", "profile", "objectsOn"])
  $(key).onchange = configuration;
$("calibration").onchange = async () => {
  const file = $("calibration").files[0];
  cameraValid = !file;
  centerFraction = 0.5;
  for (const field of ["focal_px", "height_m", "pitch_deg"])
    $(field).value = "";
  text("cameraStatus", "");
  if (!file) return;
  try {
    if (file.size > 16384) throw Error();
    const data = JSON.parse(await file.text());
    if (file !== $("calibration").files[0]) return;
    for (const field of ["focal_px", "height_m", "pitch_deg"]) {
      if (!Number.isFinite(data[field])) throw Error();
      $(field).value = data[field];
      if (!$(field).validity.valid) throw Error();
    }
    centerFraction = data.center_fraction ?? 0.5;
    if (
      !Number.isFinite(centerFraction) ||
      centerFraction < 0.2 ||
      centerFraction > 0.8
    )
      throw Error();
    cameraValid = true;
    text("cameraStatus", "Camera inputs loaded. Verify against the recording.");
  } catch {
    text(
      "cameraStatus",
      "Check focal_px, height_m, pitch_deg and optional center_fraction in the JSON file.",
    );
  }
};
function remainingTime(totalSeconds) {
  const total = Math.max(0, Math.ceil(totalSeconds));
  if (total <= 60) return total + (total === 1 ? " second" : " seconds");
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const minuteText = minutes + (minutes === 1 ? " minute" : " minutes");
  if (seconds === 0) return minuteText;
  return minuteText + " " + seconds + (seconds === 1 ? " second" : " seconds");
}
function progressLabel(info) {
  const fraction = Math.max(
    0,
    Math.min(0.999, info.video_time / info.metadata.duration),
  );
  const eta =
    info.elapsed >= 3 && fraction > 0.05
      ? " · ~" +
        remainingTime((info.elapsed * (1 - fraction)) / fraction) +
        " remaining"
      : "";
  text(
    "stageName",
    providerName(info) +
      " · " +
      (info.stage || "Queued") +
      " · " +
      Math.floor(100 * fraction) +
      "%" +
      eta,
  );
  document.querySelector("progress").value = fraction;
}
function tab(name) {
  for (const b of $("tabs").children) {
    const active = b.dataset.tab === name;
    b.setAttribute("aria-pressed", String(active));
    show(b.dataset.tab, active);
  }
  if (name === "route") paintMap();
}
for (const b of $("tabs").children) b.onclick = () => tab(b.dataset.tab);
$("play").onclick = () =>
  video.paused ? video.play().catch(fail) : video.pause();
$("rate").onchange = () => (video.playbackRate = parseFloat($("rate").value));
$("scrub").oninput = () => seek(+$("scrub").value);
$("full").onclick = () =>
  (document.fullscreenElement
    ? document.exitFullscreen()
    : $("stage").requestFullscreen()
  ).catch(fail);
video.addEventListener("play", () => {
  text("play", "Ⅱ");
  $("play").setAttribute("aria-label", "Pause");
  alignPeer(video.currentTime, true);
});
video.addEventListener("pause", () => {
  text("play", "▶");
  $("play").setAttribute("aria-label", "Play");
  peer.pause();
});
video.addEventListener("waiting", () => peer.pause());
video.addEventListener("playing", () => alignPeer(video.currentTime, true));
video.addEventListener(
  "ratechange",
  () => (peer.playbackRate = video.playbackRate),
);
function alignPeer(t, exact = false) {
  if ($("secondary").hidden || peer.readyState < 1) return;
  if (Math.abs(peer.currentTime - t) > (exact ? 0.002 : 0.075))
    peer.currentTime = t;
  if (!video.paused && peer.paused && !video.ended)
    peer.play().catch((e) => {
      if (e.name !== "AbortError") fail(e);
    });
}
peer.onloadedmetadata = () => alignPeer(video.currentTime, true);
peer.onerror = () =>
  fail(
    Error(
      "Second view unavailable. Check the original codec or run retention.",
    ),
  );
function single() {
  peer.pause();
  show("secondary", false);
  show("peerOverlay", false);
  show("primaryName", false);
  $("split").setAttribute("aria-pressed", "false");
  if (peer.hasAttribute("src")) {
    peer.removeAttribute("src");
    peer.load();
  }
}
function pairView(compare) {
  if ($("layers").hidden) mode(true);
  single();
  show("secondary", true);
  show("primaryName", true);
  text("primaryName", compare ? providerName(job) : "Analyzed");
  text("peerName", compare ? providerName(other.job) : "Original · unblurred");
  show("peerOverlay", compare);
  if (compare) {
    $("peerOverlay").width = canvas.width;
    $("peerOverlay").height = canvas.height;
    sync(video.currentTime, true);
  }
  peer.src =
    compare && (sourceUnavailable || check("previewBlur"))
      ? other.path + "/files/review.mp4"
      : source;
  peer.playbackRate = video.playbackRate;
  $("split").setAttribute("aria-pressed", String(!compare));
}
$("split").onclick = () => pairView(false);
function clockTick(t) {
  $("scrub").value = t;
  alignPeer(t, video.paused);
  if (summary && !$("analysis").hidden) paintBands(t);
}
async function removeRun(url) {
  const res = await fetch(url, {
    method: "DELETE",
    headers: { "X-GeoVideo": "1" },
  });
  if (!res.ok && res.status !== 404) throw Error("Unable to remove analysis.");
}
async function dropPeer() {
  if (other) {
    await removeRun(other.path);
    other = null;
  }
  single();
  show("swap", false);
  show("comparison", false);
  text("pairStatus", "");
}
$("clear").onclick = async () => {
  if (
    !confirm(
      "Clear the derived files and sidecars for both runs? The selected video will stay available.",
    )
  )
    return;
  try {
    await dropPeer();
    job = await api(path + "/results", "DELETE");
    $("again").click();
    summary = current = null;
    reviews.clear();
    fixes = [];
    sites = [];
    siteList = [];
    mapHits = [];
    mapBase = null;
    project = null;
    $("evidence").replaceChildren();
    $("catalog").replaceChildren();
    $("track").replaceChildren();
    $("objects").replaceChildren();
    map.getContext("2d").clearRect(0, 0, map.width, map.height);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    clearRaster();
    tracks = [];
    starts = [];
    pages.clear();
    index = -1;
    metadata();
    text("run", "Analyze video");
  } catch (e) {
    fail(e);
  }
};
function updateCategories() {
  const select = $("category");
  const selectedLabel = select.value;
  const labels = new Set([
    ...Object.keys(summary.unique_tracks),
    ...Object.keys(other?.summary.unique_tracks ?? {}),
  ]);
  select.options.length = 1;
  for (const label of labels) select.add(new Option(label, label));
  if (labels.has(selectedLabel)) select.value = selectedLabel;
}
function comparison() {
  updateCategories();
  const table = document.createElement("table");
  for (const row of [
    ["Measured", providerName(job), providerName(other.job)],
    ["Worker seconds", job.elapsed.toFixed(2), other.job.elapsed.toFixed(2)],
    ["Frames/s", job.fps.toFixed(1), other.job.fps.toFixed(1)],
    [
      "Unique tracks",
      ...[summary, other.summary].map((s) =>
        Object.values(s.unique_tracks).reduce((a, b) => a + b, 0),
      ),
    ],
    [
      "Frames with paint",
      summary.frames_with_boundaries,
      other.summary.frames_with_boundaries,
    ],
    ["Detections", summary.detections, other.summary.detections],
    [
      "Mean score",
      ...[summary, other.summary].map((s) =>
        s.mean_score == null ? "—" : percent(s.mean_score),
      ),
    ],
    [
      "Scores ≥70%",
      ...[summary, other.summary].map((s) =>
        s.confidence_bins.slice(7).reduce((a, b) => a + b, 0),
      ),
    ],
    [
      "Scene masks",
      ...[job, other.job].map((j) =>
        j.options.provider === "geovision" &&
        j.options.surface &&
        j.options.mode !== "fast"
          ? "Yes"
          : "—",
      ),
    ],
  ]) {
    const line = table.insertRow();
    for (const field of row) line.insertCell().textContent = field;
  }
  $("comparison").replaceChildren(
    table,
    element(
      "p",
      "Both views use the same recording and display filters. Confidence scores vary by model.",
    ),
  );
  show("comparison", true);
  show("swap", true);
  text("compare", "View both models");
  text("pairStatus", "");
  pairView(true);
}
function compareTargetChanged() {
  const reuse = other?.job.options.provider === $("compareModel").value;
  text("compare", reuse ? "View both models" : "Compare models");
  if (other)
    text(
      "pairStatus",
      reuse ? "" : "A new comparison replaces the second run.",
    );
}
$("compareModel").onchange = compareTargetChanged;
$("compare").onclick = async () => {
  const target = $("compareModel").value;
  if (other?.job.options.provider === target) {
    comparison();
    return;
  }
  if (comparing) return;
  text("error", "");
  busy(true, "Preparing second run…");
  $("compareModel").disabled = $("swap").disabled = true;
  $("compare").disabled = $("again").disabled = $("clear").disabled = true;
  $("cancel").disabled = true;
  try {
    let second = await api(
      path + "/compare?provider=" + encodeURIComponent(target),
      "POST",
    );
    comparing = "/videos/" + second.key;
    $("cancel").disabled = false;
    while (["queued", "processing"].includes(second.status)) {
      progressLabel(second);
      text(
        "state",
        second.frames + " frames · " + seconds(second.video_time) + " · CPU",
      );
      await wait(400);
      second = await api(comparing);
    }
    if (second.status !== "complete")
      throw Error(second.error || "Comparison cancelled.");
    const report = await api(comparing + "/files/summary.json");
    if (other) await dropPeer();
    other = { job: second, path: comparing, summary: report, pages: new Map() };
    comparing = "";
    comparison();
  } catch (e) {
    fail(e);
    if (comparing) await removeRun(comparing).catch(fail);
  } finally {
    comparing = "";
    $("cancel").disabled = false;
    busy(false);
    $("compareModel").disabled = $("swap").disabled = false;
    $("compare").disabled = $("again").disabled = $("clear").disabled = false;
  }
};
$("swap").onclick = async () => {
  video.pause();
  single();
  const prev = { job, path, summary, pages: new Map(pages) };
  job = other.job;
  path = other.path;
  other = prev;
  $("model").value = job.options.provider;
  configuration();
  try {
    await complete();
    comparison();
  } catch (e) {
    fail(e);
  }
};
async function loadReport() {
  const [data, catalog, geo] = await Promise.all(
    ["summary.json", "tracks.json", "sites.geojson"].map((file) =>
      api(path + "/files/" + file),
    ),
  );
  summary = data;
  tracks = catalog;
  current = null;
  visible = [];
  selected = null;
  updateCategories();
  $("trackSearch").value = "";
  $("trackSearch").hidden = tracks.length <= 100;
  refreshCatalog();
  $("track").replaceChildren();
  $("totals").replaceChildren();
  const count = (groups, ...keys) =>
    job.options.objects &&
    (!job.options.groups || groups.some((g) => job.options.groups.includes(g)))
      ? keys.reduce((total, key) => total + (data.unique_tracks[key] || 0), 0)
      : null;
  for (const [name, value] of [
    [
      "Vehicle tracks",
      count(["vehicles", "motorcycles"], "car", "bus", "truck", "motorcycle"),
    ],
    ["Person tracks", count(["people"], "person")],
    ["Cycle tracks", count(["cycles"], "bicycle")],
    [
      "Event candidates",
      job.options.mode === "fast" ? null : data.event_candidates.length,
    ],
  ]) {
    const cell = element("div", "");
    cell.append(element("span", name), element("b", value ?? "—"));
    $("totals").append(cell);
  }
  text(
    "storage",
    sizeLabel(job.storage_bytes) +
      " including source · " +
      job.frames +
      " frames · " +
      data.frames_with_position +
      " located",
  );
  text(
    "statistics",
    Object.entries(data.unique_tracks)
      .map(([k, n]) => k + " × " + n)
      .join(" · ") || "No object tracks",
  );
  text(
    "breakdown",
    data.detections +
      " detections · " +
      job.options.mode +
      " · " +
      job.peak_mb +
      " MiB peak worker memory",
  );
  $("csv").href = path + "/files/frames.csv";
  $("report").href = path + "/files/summary.json";
  const targets = Object.keys(providerLabels).filter(
    (key) =>
      key !== job.options.provider &&
      capabilities?.[key]?.available &&
      capabilities[key].modes.includes(job.options.mode),
  );
  const picker = $("compareModel");
  picker.replaceChildren(
    ...targets.map((key) => new Option(providerLabels[key], key)),
  );
  if (other) picker.value = other.job.options.provider;
  $("compare").disabled = picker.disabled = !targets.length;
  show("compareModel", targets.length > 0);
  document.querySelector('label[for="compareModel"]').hidden = !targets.length;
  text(
    "pairStatus",
    targets.length
      ? ""
      : job.options.mode === "detail"
        ? "Choose Balanced for a paired run."
        : "Install a second model to compare.",
  );
  compareTargetChanged();
  setSurvey(geo);
  setBands();
  tab("inspect");
}

function refreshCatalog() {
  const q = $("trackSearch").value.trim().toLowerCase();
  const matching = q
    ? tracks.filter(
        (item) =>
          item.label.includes(q) || String(item.id) === q.replace(/^#/, ""),
      )
    : tracks;
  $("catalog").replaceChildren(new Option("Jump to track", ""));
  for (const item of matching.slice(0, 100))
    $("catalog").add(
      new Option(
        item.label + " #" + item.id + " · " + seconds(item.start),
        item.id,
      ),
    );
  $("catalog").hidden = !tracks.length;

  show("catalogNote", tracks.length > 100);
  text(
    "catalogNote",
    `Showing ${Math.min(100, matching.length)} of ${matching.length} matches` +
      (summary.catalog_truncated
        ? " · First 10,000 tracks indexed. See NDJSON for all."
        : ""),
  );
}
$("trackSearch").oninput = refreshCatalog;

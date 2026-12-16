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
function providerName(run) {
  if (run.options.provider !== "geovision") return "Open-source CV";
  return run.model_version?.match(/SherpAI GeoVision v\d+/)?.[0] || "SherpAI GeoVision";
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
  const model = capabilities[$("model").value],
    custom = !!model.experimental;
  $("profile").options[2].disabled = !model.modes.includes("detail");
  if (!model.modes.includes($("profile").value))
    $("profile").value = "balanced";
  const mode = $("profile").value,
    fast = mode === "fast";
  text(
    "capability",
    (custom
      ? "PyTorch-trained on real road scenes. "
      : "NanoDet · Established road-user detector. ") +
      (custom && model.version !== "GeoVision v2" ? "" : model.benchmark) +
      (!capabilities.geovision.available
        ? " Restore the bundled GeoVision v2 checkpoints to enable it."
        : ""),
  );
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
    option.disabled =
      !check("objectsOn") || (custom && option.value === "animals");
    option.parentElement.hidden = custom && option.value === "animals";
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
    $("model").options[1].disabled = !c.geovision.available;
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
function progressLabel(info) {
  const fraction = Math.max(
    0,
    Math.min(0.999, info.video_time / info.metadata.duration),
  );
  const eta =
    info.elapsed >= 3 && fraction > 0.05
      ? " · ~" +
        Math.ceil((info.elapsed * (1 - fraction)) / fraction) +
        " s remaining"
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
  text(
    "peerName",
    compare ? providerName(other.job) : "Original · unblurred",
  );
  peer.src = compare ? other.path + "/files/annotated.mp4" : source;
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
function comparison() {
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
      "Counts and scores are model outputs. Accuracy requires labeled reference frames. The second view uses the saved MP4 layers.",
    ),
  );
  show("comparison", true);
  show("swap", true);
  text("compare", "View both models");
  text(
    "pairStatus",
    "GeoVision is experimental. Check both views for false detections.",
  );
  pairView(true);
}
$("compare").onclick = async () => {
  if (other) {
    comparison();
    return;
  }
  if (comparing) return;
  text("error", "");
  busy(true, "Preparing second run…");
  $("compare").disabled = $("again").disabled = $("clear").disabled = true;
  $("cancel").disabled = true;
  try {
    let second = await api(path + "/compare", "POST");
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
    other = { job: second, path: comparing, summary: report };
    comparing = "";
    comparison();
  } catch (e) {
    fail(e);
    if (comparing) await removeRun(comparing).catch(fail);
  } finally {
    comparing = "";
    $("cancel").disabled = false;
    busy(false);
    $("compare").disabled = $("again").disabled = $("clear").disabled = false;
  }
};
$("swap").onclick = async () => {
  video.pause();
  const prev = { job, path, summary };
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
  $("category").options.length = 1;
  for (const label of Object.keys(summary.unique_tracks))
    $("category").add(new Option(label, label));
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
  $("compare").disabled =
    job.options.mode === "detail" || !capabilities?.geovision.available;
  text("compare", "Compare models");
  text(
    "pairStatus",
    job.options.mode === "detail"
      ? "Choose Balanced for a paired run."
      : !capabilities?.geovision.available
        ? "Install GeoVision to compare."
        : "",
  );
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

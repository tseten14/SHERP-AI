// Local WGS84 view. No network basemap or route interpolation through gaps.
let fixes = [],
  sites = [],
  siteList = [],
  sitePage = 0,
  mapHits = [];
const reviews = new Map();
const map = $("routeMap");
function setSurvey(data) {
  fixes = data.features.filter(
    (f) => f.properties.role === "recording vehicle" && f.geometry,
  );
  sites = data.features.filter(
    (f) => f.properties.role === "camera observation only",
  );
  sites.forEach((f, i) => {
    f.properties.review_status =
      reviews.get(job.job_id + "/" + i) || "Unreviewed";
  });
  $("kind").replaceChildren(new Option("All observations", ""));
  for (const kind of new Set(sites.map((f) => f.properties.kind)))
    $("kind").add(new Option(kind, kind));
  show("mapBox", fixes.length > 0);
  text(
    "mapNote",
    fixes.length
      ? fixes.length + " GPS fixes · " + job.gps_rejected + " rejected jumps"
      : "A valid GPS log and location permission are required. File metadata alone cannot provide a route.",
  );
  for (const key of ["observedDate", "bounds"]) $(key).value = "";
  $("minSite").value = 0;
  filterSites();
  prepareMap();
}
let mapBase, project;
function prepareMap() {
  if (!fixes.length) return;
  const [lon, lat] = fixes[0].geometry.coordinates;
  const point = ([x, y]) => [
    (((x - lon + 540) % 360) - 180) * 111195 * Math.cos((lat * Math.PI) / 180),
    (lat - y) * 111195,
  ];
  let l = 0,
    r = 0,
    t = 0,
    b = 0;
  for (const f of fixes) {
    const [x, y] = point(f.geometry.coordinates);
    l = Math.min(x, l);
    r = Math.max(x, r);
    t = Math.min(y, t);
    b = Math.max(y, b);
  }
  const scale = Math.min(490 / Math.max(20, r - l), 430 / Math.max(20, b - t));
  project = (p) => {
    const [x, y] = point(p);
    return [300 + (x - (l + r) / 2) * scale, 270 + (y - (t + b) / 2) * scale];
  };
  mapBase = document.createElement("canvas");
  mapBase.width = 600;
  mapBase.height = 540;
  const c = mapBase.getContext("2d");
  c.fillStyle = "#102236";
  c.fillRect(0, 0, 600, 540);
  c.strokeStyle = "#22384e";
  for (let i = 0; i < 600; i += 60) {
    c.beginPath();
    c.moveTo(0, i);
    c.lineTo(600, i);
    c.moveTo(i, 0);
    c.lineTo(i, 540);
    c.stroke();
  }
  c.fillStyle = "#c9dfef";
  c.font = "22px system-ui";
  c.fillText("↑ N", 532, 38);
  const meters = 10 ** Math.floor(Math.log10(170 / scale));
  c.fillRect(28, 508, meters * scale, 4);
  c.fillText(meters >= 1000 ? meters / 1000 + " km" : meters + " m", 28, 494);
  mapHits = [];
  for (const matched of [false, true]) {
    c.strokeStyle = matched ? "#ffca77" : "#5aaaff";
    c.lineWidth = matched ? 4 : 7;
    c.setLineDash(matched ? [10, 7] : []);
    c.beginPath();
    let last = -Infinity;
    for (const f of fixes) {
      const p = f.properties,
        coords = matched ? p.match?.projection : f.geometry.coordinates;
      if (!coords) {
        last = -Infinity;
        continue;
      }
      const [x, y] = project(coords);
      if (p.t - last > 2) c.moveTo(x, y);
      else c.lineTo(x, y);
      last = p.t;
      if (!matched) {
        mapHits.push({ x, y, t: p.t });
        c.fillStyle = "#80bbff";
        c.fillRect(x - 2, y - 2, 4, 4);
      }
    }
    c.stroke();
  }
  c.setLineDash([]);
  for (const f of sites) {
    if (!f.geometry) continue;
    const [x, y] = project(f.geometry.coordinates);
    c.fillStyle = "#67debb";
    c.fillRect(x - 6, y - 6, 12, 12);
    mapHits.push({ x, y, t: f.properties.start, site: f });
  }
  for (const event of summary.event_candidates) {
    const f = fixes[floorIndex(fixes, event.start, (v) => v.properties.t)];
    if (Math.abs(event.start - f.properties.t) > 0.25) continue;
    const [x, y] = project(f.geometry.coordinates);
    c.fillStyle = "#ffa48c";
    c.beginPath();
    c.moveTo(x, y - 10);
    c.lineTo(x - 9, y + 7);
    c.lineTo(x + 9, y + 7);
    c.fill();
    mapHits.push({ x, y, t: event.start });
  }
}
function paintMap() {
  if (!fixes.length || $("route").hidden) return;
  const c = map.getContext("2d");
  c.drawImage(mapBase, 0, 0);
  const sensor = current?.measurements.telemetry;
  if (sensor?.lon == null) {
    text("fix", "No current fix");
    return;
  }
  const [x, y] = project([sensor.lon, sensor.lat]);
  c.fillStyle = "white";
  c.strokeStyle = "#065c8c";
  c.lineWidth = 5;
  c.beginPath();
  c.arc(x, y, 12, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  const match = current.measurements.match;
  text(
    "fix",
    sensor.lat.toFixed(5) +
      ", " +
      sensor.lon.toFixed(5) +
      " · " +
      (sensor.accuracy_m != null
        ? "±" + sensor.accuracy_m + " m"
        : "accuracy unknown") +
      (sensor.interpolated ? " · interpolated" : "") +
      (match
        ? " · " +
          match.segment +
          " (" +
          (match.ambiguous ? "ambiguous, " : "") +
          match.residual_m.toFixed(1) +
          " m residual)"
        : ""),
  );
}
map.onclick = (e) => {
  const [x, y] = imagePoint(
    map.getBoundingClientRect(),
    600,
    540,
    e.clientX,
    e.clientY,
  );
  let best = 28,
    hit;
  for (const candidate of mapHits) {
    const d = Math.hypot(candidate.x - x, candidate.y - y);
    if (d <= best && candidate.t >= 0 && candidate.t <= job.metadata.duration) {
      best = d;
      hit = candidate;
    }
  }
  if (hit) {
    seek(hit.t);
    if (hit.site)
      text(
        "mapNote",
        hit.site.properties.kind + " · camera site at " + seconds(hit.t),
      );
  }
};
function filterSites() {
  const raw = $("bounds").value.trim(),
    limits = raw.split(",").map(Number);
  text("minLabel", $("minSite").value + "%");
  sitePage = 0;
  siteList = sites.filter((f) => {
    const p = f.properties;
    if ($("kind").value && p.kind !== $("kind").value) return false;
    if (
      $("observedDate").value &&
      !p.first_observed_utc?.startsWith($("observedDate").value)
    )
      return false;
    if (raw) {
      const [x, y] = f.geometry?.coordinates || [];
      if (
        limits.length !== 4 ||
        !(x >= limits[0] && y >= limits[1] && x <= limits[2] && y <= limits[3])
      )
        return false;
    }
    return p.max_score * 100 >= +$("minSite").value;
  });
  listSites();
}
for (const key of ["kind", "observedDate", "minSite", "bounds"])
  $(key).oninput = filterSites;
$("earlier").onclick = () => {
  sitePage--;
  listSites();
};
$("later").onclick = () => {
  sitePage++;
  listSites();
};
function listSites() {
  const entry = siteList[sitePage],
    target = $("evidence");
  target.replaceChildren();
  $("earlier").disabled = sitePage <= 0;
  $("later").disabled = sitePage + 1 >= siteList.length;
  text(
    "position",
    entry ? sitePage + 1 + " / " + siteList.length : "No matches",
  );
  $("reviewed").disabled = !sites.length;
  if (!entry) return;
  const still = element("canvas", "");
  still.setAttribute("aria-label", "Evidence from the processed video");
  still.hidden = true;
  const caption = element("small", "");
  const p = entry.properties,
    select = document.createElement("select");
  select.setAttribute("aria-label", "Reviewer decision");
  for (const title of [
    "Unreviewed",
    "Confirmed by reviewer",
    "Rejected by reviewer",
  ])
    select.add(new Option(title, title));
  select.value = p.review_status;
  const key = job.job_id + "/" + sites.indexOf(entry);
  select.onchange = () => {
    reviews.set(key, select.value);
    p.review_status = select.value;
  };
  target.append(
    element("strong", p.kind + " · " + percent(p.max_score) + " peak"),
    element(
      "p",
      p.count + " observations · " + (p.first_observed_utc || "date unknown"),
    ),
    element(
      "p",
      entry.geometry
        ? "Camera " +
            entry.geometry.coordinates
              .slice()
              .reverse()
              .map((n) => n.toFixed(5))
              .join(", ") +
            (p.accuracy_m != null
              ? " ±" + p.accuracy_m + " m"
              : " · accuracy unknown")
        : "Location unavailable",
    ),
    ...p.evidence.map((v) =>
      action("Show evidence · " + seconds(v.time), () => {
        // Capture only a decoded frame of this job's review copy. Never sample the original.
        const expected = path + "/files/review.mp4";
        still.hidden = true;
        caption.textContent = "Loading frame…";
        video.pause();
        function capture() {
          if (
            !still.isConnected ||
            !video.currentSrc.endsWith(expected) ||
            Math.abs(video.currentTime - v.time) > 0.0001 ||
            video.readyState < 2 ||
            video.seeking
          )
            return;
          still.width = Math.min(video.videoWidth, 640);
          still.height = Math.round(
            (still.width * video.videoHeight) / video.videoWidth,
          );
          still
            .getContext("2d")
            .drawImage(video, 0, 0, still.width, still.height);
          still.hidden = false;
          caption.textContent =
            "Frame " +
            (v.frame + 1) +
            " · " +
            seconds(v.time) +
            " · " +
            (job.options.faces || job.options.vehicles || job.options.plates
              ? "Check blurring"
              : "Unblurred");
        }
        video.addEventListener("seeked", capture, { once: true });
        if ($("layers").hidden || !video.currentSrc.endsWith(expected)) {
          $("previewBlur").checked = true;
          mode(true, v.time);
        } else seek(v.time);
        capture();
      }),
    ),
    still,
    caption,
    select,
  );
}
$("reviewed").onclick = () => {
  const content = JSON.stringify({
    type: "FeatureCollection",
    features: sites,
  });
  const link = document.createElement("a");
  link.download = "reviewed-sites.geojson";
  link.href = URL.createObjectURL(
    new Blob([content], { type: "application/geo+json" }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

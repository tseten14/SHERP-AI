// Map CSS coordinates back through object-fit: contain, including fullscreen and split layouts.
function imagePoint(rect, width, height, x, y) {
  const scale = Math.min(rect.width / width, rect.height / height);
  return [
    (x - rect.left - rect.width / 2) / scale + width / 2,
    (y - rect.top - rect.height / 2) / scale + height / 2,
  ];
}
canvas.onclick = (e) => {
  const [x, y] = imagePoint(
    canvas.getBoundingClientRect(),
    canvas.width,
    canvas.height,
    e.clientX,
    e.clientY,
  );
  const hit = visible.find((d) => {
    const [l, t, r, b] = d.box;
    return x >= l && x < r && y >= t && y < b;
  });
  if (hit) pick(hit.track);
};
function pick(id, jump = false) {
  video.pause();
  selected = id;
  tab("inspect");
  $("catalog").value = String(id);
  const item = tracks.find((v) => v.id === id);
  if (jump && item) seek(item.start);
  sync(shown, true);
}
$("catalog").onchange = () => pick(+$("catalog").value || null, true);
function inspectFrame(obs) {
  current = obs;
  paintMap();
  const item = tracks.find((v) => v.id === selected);
  const d = obs.detections.find((v) => v.track === selected);
  if (!item && !d) {
    $("track").replaceChildren();
    return;
  }
  const lines = [
    element("strong", (item || d).label + " #" + selected + " · this run"),
  ];
  if (item) {
    lines.push(
      element(
        "p",
        item.samples +
          " observations · " +
          seconds(item.end - item.start) +
          " span · " +
          percent(item.mean) +
          " mean",
      ),
      action("First · " + seconds(item.start), () => seek(item.start)),
      action("Last · " + seconds(item.end), () => seek(item.end)),
    );
  }
  if (d) {
    lines.push(
      element(
        "p",
        "Score " +
          percent(d.confidence) +
          " · " +
          d.trajectory.length +
          " recent positions",
      ),
    );
    if (d.trajectory.length > 1) {
      const [x, y] = d.trajectory[0],
        end = d.trajectory.at(-1);
      lines.push(
        element(
          "p",
          "Image displacement " +
            (end[0] - x) +
            ", " +
            (end[1] - y) +
            " px, including camera motion",
        ),
      );
    }
    lines.push(
      element(
        "p",
        d.relative_closeness == null
          ? "Relative depth unavailable"
          : "Relative closeness " +
              d.relative_closeness.toFixed(2) +
              " (unitless)",
      ),
      element(
        "p",
        d.range_estimate
          ? "~" +
              d.range_estimate.longitudinal_m.toFixed(1) +
              " m forward · flat-road assumption"
          : "Metric range unavailable",
      ),
      element(
        "p",
        d.closing
          ? "Conditional TTC ~" + d.closing.ttc_s + " s"
          : "TTC unavailable",
      ),
    );
    if (d.light_pattern)
      lines.push(element("p", "Light pattern · " + d.light_pattern));
    if (d.forecast)
      lines.push(
        element(
          "small",
          "0.5 s linear forecast · fit residual " +
            Math.hypot(...d.forecast.fit_rmse_px).toFixed(1) +
            " px",
        ),
      );
  } else lines.push(element("p", "Outside the current frame."));
  for (const event of summary.event_candidates
    .filter((v) => v.track === selected)
    .slice(0, 12))
    lines.push(
      action(event.type + " · " + seconds(event.start), () =>
        seek(event.start),
      ),
    );
  $("track").replaceChildren(...lines);
}
const chart = $("timeline");
let bandStart = 0,
  span = 0,
  bandLeft = 0,
  rows = [],
  dragging = false;
function setBands() {
  const control = $("bandFilter");
  control.replaceChildren(new Option("All rows", ""));
  for (const name of Object.keys(summary.bands))
    control.add(new Option(name, name));
  $("zoom").value = "1";
  bandStart = 0;
  requestAnimationFrame(() => paintBands(video.currentTime || 0, true));
}
function updateScale() {
  paintBands(shown, true);
}
$("zoom").onchange = $("bandFilter").onchange = updateScale;
new ResizeObserver(() => {
  if (summary && !$("analysis").hidden) updateScale();
}).observe($("bands"));
function paintBands(t, force = false) {
  const w = chart.clientWidth;
  if (!w || !summary) return;
  const duration = Math.max(
    summary.metadata.duration,
    summary.stats.video_time,
  );
  const width = duration / +$("zoom").value;
  if (force || (!dragging && (t < bandStart || t > bandStart + span))) {
    span = width;
    bandStart = Math.min(duration - span, Math.max(0, t - span / 2));
    rows = Object.keys(summary.bands).filter(
      (k) => !$("bandFilter").value || k === $("bandFilter").value,
    );
    const h = 30 + Math.max(rows.length, 1) * 25;
    chart.width = w * 2;
    chart.height = h * 2;
    const c = chart.getContext("2d"),
      styles = getComputedStyle(document.body);
    c.scale(2, 2);
    c.font = "12px system-ui";
    bandLeft = w < 500 ? 87 : 107;
    const trackWidth = w - bandLeft;
    c.fillStyle = styles.getPropertyValue("--sub");
    for (let i = 0; i <= 4; i++) {
      c.textAlign = i === 4 ? "right" : i === 0 ? "left" : "center";
      c.fillText(
        (bandStart + (i * span) / 4).toFixed(1) + "s",
        bandLeft + (trackWidth * i) / 4,
        15,
      );
    }
    c.textAlign = "left";
    if (!rows.length) c.fillText("No activity recorded", 4, 41);
    rows.forEach((name, j) => {
      const y = 26 + j * 25;
      c.fillStyle = styles.getPropertyValue("--ink");
      c.fillText(name, 0, y + 12);
      c.fillStyle = styles.getPropertyValue("--soft");
      c.fillRect(bandLeft, y, trackWidth, 15);
      c.fillStyle =
        {
          Vehicles: "#488ccc",
          People: "#339d8e",
          Cycles: "#c99848",
          Events: "#cf6e53",
          GPS: "#368b78",
          Lanes: "#9c80ca",
        }[name] || "#718da6";
      const bins = summary.bands[name],
        dt = summary.bin_seconds;
      let i = Math.floor(bandStart / dt);
      while (i < bins.length && i * dt <= bandStart + span) {
        if (!bins[i]) {
          i++;
          continue;
        }
        const x = Math.max(0, (i * dt - bandStart) / span);
        while (bins[i]) i++;
        const end = Math.min(1, (i * dt - bandStart) / span);
        c.fillRect(
          bandLeft + x * trackWidth,
          y,
          Math.max(1, (end - x) * trackWidth),
          15,
        );
      }
    });
  }
  const fraction = Math.min(1, Math.max(0, (t - bandStart) / span));
  $("cursor").style.left =
    `calc(${fraction * 100}% + ${(1 - fraction) * bandLeft}px)`;
}
function chartPosition(e) {
  const rect = chart.getBoundingClientRect();
  return (
    bandStart +
    span *
      Math.max(
        0,
        Math.min(
          1,
          (e.clientX - rect.left - bandLeft) / (rect.width - bandLeft),
        ),
      )
  );
}
chart.onpointerdown = (e) => {
  chart.setPointerCapture(e.pointerId);
  dragging = true;
  const t = chartPosition(e);
  const row =
    rows[Math.floor((e.clientY - chart.getBoundingClientRect().top - 26) / 25)];
  const cue =
    row === "Events" &&
    summary.event_candidates.find(
      (v) =>
        Math.abs(v.start - t) <= Math.max(summary.bin_seconds, span * 0.01),
    );
  seek(cue ? cue.start : t);
};
chart.onpointermove = (e) => {
  const t = chartPosition(e);
  text("hoverTime", seconds(t));
  if (dragging) seek(t);
};
chart.onpointerleave = () => text("hoverTime", "");
chart.onlostpointercapture = () => {
  dragging = false;
};

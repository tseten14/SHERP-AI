"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import map from "./account-map-data.json";

const colors = {
  ground: "#102a32",
  grid: "#226173",
  street: "#759494",
  tree: "#78ae9a",
  route: "#f2b975",
  text: "#f3f8ea",
};

const motionQuery = "(prefers-reduced-motion: reduce)";
const reducedMotion = () => window.matchMedia(motionQuery).matches;
function subscribeToMotion(callback: () => void) {
  const preference = window.matchMedia(motionQuery);
  preference.addEventListener("change", callback);
  return () => preference.removeEventListener("change", callback);
}

const route = map.route.map(([x, y], index) => ({
  x,
  y,
  distance: index
    ? Math.hypot(x - map.route[index - 1][0], y - map.route[index - 1][1])
    : 0,
}));
const offsets = route.map((node) => node.distance);
for (let i = 1; i < offsets.length; i++) offsets[i] += offsets[i - 1];
const routeLength = offsets[offsets.length - 1];

function routePoint(distance: number) {
  const index = offsets.findIndex((offset) => offset >= distance);
  if (index < 1) return route[0];
  const a = route[index - 1],
    b = route[index];
  const t = (distance - offsets[index - 1]) / b.distance;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function drawStreets(ctx: CanvasRenderingContext2D, lines: number[][]) {
  ctx.beginPath();
  for (const points of lines) {
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2)
      ctx.lineTo(points[i], points[i + 1]);
  }
  ctx.stroke();
}

function drawBase(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = colors.ground;
  ctx.fillRect(0, 0, map.size, map.size);
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 0.5;
  ctx.globalAlpha = 0.65;
  ctx.beginPath();
  for (let i = 0; i < map.size; i += 80) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i, map.size);
    ctx.moveTo(0, i);
    ctx.lineTo(map.size, i);
  }
  ctx.stroke();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = colors.street;
  ctx.lineWidth = 1.1;
  ctx.globalAlpha = 0.56;
  drawStreets(ctx, map.roads);
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = 2.4;
  ctx.globalAlpha = 0.54;
  drawStreets(ctx, map.avenues);

  ctx.fillStyle = colors.tree;
  ctx.globalAlpha = 0.58;
  ctx.beginPath();
  for (let i = 0; i < map.trees.length; i += 2) {
    const x = map.trees[i],
      y = map.trees[i + 1];
    ctx.moveTo(x + 1.8, y);
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.strokeStyle = colors.route;
  ctx.globalAlpha = 0.52;
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 6]);
  drawStreets(ctx, [map.route.flat()]);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function drawTrace(ctx: CanvasRenderingContext2D, distance: number) {
  const start = Math.max(0, distance - 125);
  const lead = routePoint(distance);
  const trail = routePoint(start);
  ctx.beginPath();
  ctx.moveTo(trail.x, trail.y);
  route.forEach(({ x, y }, i) => {
    if (offsets[i] > start && offsets[i] < distance) ctx.lineTo(x, y);
  });
  ctx.lineTo(lead.x, lead.y);
  ctx.strokeStyle = colors.route;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 13;
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(lead.x, lead.y, 8, 0, Math.PI * 2);
  ctx.fillStyle = colors.route;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(lead.x, lead.y, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = colors.text;
  ctx.fill();
}

export function AccountMapAnimation() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const distance = useRef(routeLength * 0.48);
  const reduced = useSyncExternalStore(
    subscribeToMotion,
    reducedMotion,
    () => true,
  );
  const [playback, setPlayback] = useState<boolean | null>(null);
  const playing = playback ?? !reduced;

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    // Cache the street drawing at the current size. Only the moving trace changes per frame.
    const base = document.createElement("canvas");
    const baseCtx = base.getContext("2d");
    if (!element || !ctx || !baseCtx) return;

    let scale = 1;
    let x = 0;
    let y = 0;
    let visible = false;
    let frame = 0;
    let previous = 0;

    function paint() {
      if (!ctx) return;
      ctx.resetTransform();
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, x, y);
      drawTrace(ctx, distance.current);
    }

    function resize() {
      if (!element || !baseCtx) return;
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(clientWidth * ratio);
      const height = Math.round(clientHeight * ratio);
      element.width = base.width = width;
      element.height = base.height = height;
      scale = Math.max(width, height) / map.size;
      if (width > height * 1.25) scale *= 1.18;
      x = (width - map.size * scale) / 2;
      // Keep the downtown trace above the caption when a wide panel crops the map.
      y = (height - map.size * scale) * 0.96;
      baseCtx.fillStyle = colors.ground;
      baseCtx.fillRect(0, 0, width, height);
      baseCtx.setTransform(scale, 0, 0, scale, x, y);
      drawBase(baseCtx);
      paint();
      element.dataset.ready = "true";
    }

    function advance(now: number) {
      if (!previous) previous = now;
      if (now - previous >= 32) {
        distance.current =
          (distance.current + ((now - previous) * routeLength) / 17000) %
          routeLength;
        previous = now;
        paint();
      }
      frame = requestAnimationFrame(advance);
    }

    function updatePlayback() {
      if (playing && visible && !document.hidden) {
        if (!frame) frame = requestAnimationFrame(advance);
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
        previous = 0;
      }
    }

    resize();
    const sizes = new ResizeObserver(resize);
    sizes.observe(element);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updatePlayback();
    });
    intersection.observe(element);
    document.addEventListener("visibilitychange", updatePlayback);
    return () => {
      sizes.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", updatePlayback);
      cancelAnimationFrame(frame);
    };
  }, [playing]);

  return (
    <>
      <canvas className="account-map-canvas" ref={canvas} aria-hidden="true" />
      <button
        className="account-map-motion"
        type="button"
        onClick={() => setPlayback(!playing)}
      >
        {playing ? "Pause map" : "Play map"}
      </button>
    </>
  );
}

"use client";
import { toggleSurfaceFullscreen } from "./fullscreen";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { Room } from "./model";

export default function Panorama({
  room,
  names,
  onRoom,
}: {
  room: Room;
  names: Record<string, string>;
  onRoom: (id: string) => void;
}) {
  const holder = useRef<HTMLDivElement>(null),
    sceneRef = useRef<{ draw: () => void } | null>(null);
  const pose = useRef({ yaw: 0, pitch: 0, fov: 72 }),
    gesture = useRef<{ x: number; y: number } | null>(null);
  const [markers, setMarkers] = useState<
      { room: string; x: number; y: number }[]
    >([]),
    [status, setStatus] = useState<"loading" | "ready" | "image">("loading");
  const [fullscreenError, setFullscreenError] = useState(false);
  const staticView = status === "image";
  useEffect(() => {
    const host = holder.current;
    if (!host || staticView) return;
    let renderer: THREE.WebGLRenderer;
    try {
      // The sphere fills the viewport. Its edges never need multisampling.
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    } catch {
      queueMicrotask(() => setStatus("image"));
      return;
    }
    const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 20),
      scene = new THREE.Scene();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setClearColor(0x192429);
    host.appendChild(renderer.domElement);
    const material = new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
      geometry = new THREE.SphereGeometry(8, 48, 32);
    scene.add(new THREE.Mesh(geometry, material));
    const rad = Math.PI / 180;
    const vector = (yaw: number, pitch: number) =>
      new THREE.Vector3(
        Math.cos(pitch * rad) * Math.sin(yaw * rad),
        Math.sin(pitch * rad),
        -Math.cos(pitch * rad) * Math.cos(yaw * rad),
      );
    let frame = 0,
      lastWidth = 0,
      lastHeight = 0,
      stopped = false;
    const fallback = () => {
      stopped = true;
      setStatus("image");
    };
    renderer.domElement.addEventListener("webglcontextlost", fallback);
    const draw = () => {
      if (frame || stopped) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const width = host.clientWidth,
          height = host.clientHeight;
        if (!width || !height || stopped || !material.map) return;
        if (width !== lastWidth || height !== lastHeight) {
          renderer.setSize(width, height, false);
          lastWidth = width;
          lastHeight = height;
        }
        camera.aspect = width / height;
        camera.fov = pose.current.fov;
        const direction = vector(pose.current.yaw, pose.current.pitch);
        camera.lookAt(direction);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        renderer.render(scene, camera);
        setMarkers(
          (room.hotspots ?? []).flatMap((spot) => {
            const ray = vector(spot.yaw, spot.pitch);
            if (direction.dot(ray) < 0.1) return [];
            const world = ray.project(camera);
            return Math.abs(world.x) < 0.91 && Math.abs(world.y) < 0.88
              ? [
                  {
                    room: spot.room,
                    x: (world.x + 1) * 50,
                    y: (1 - world.y) * 50,
                  },
                ]
              : [];
          }),
        );
      });
    };
    const texture = new THREE.TextureLoader().load(
      room.image,
      (tex) => {
        if (stopped) return;
        material.map = tex;
        material.needsUpdate = true;
        setStatus("ready");
        draw();
      },
      undefined,
      () => {
        if (!stopped) fallback();
      },
    );
    Object.assign(texture, { colorSpace: "srgb" });
    sceneRef.current = { draw };
    const resize = new ResizeObserver(draw);
    resize.observe(host);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", fallback);
      sceneRef.current = null;
      texture.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [room, staticView]);
  const rotate = (x: number, y: number) => {
    pose.current.yaw += x;
    pose.current.pitch = Math.max(-85, Math.min(85, pose.current.pitch + y));
    sceneRef.current?.draw();
  };
  return (
    <div
      className="re-panorama"
      ref={holder}
      style={staticView ? { touchAction: "auto" } : undefined}
      tabIndex={staticView ? undefined : 0}
      aria-label={
        staticView
          ? undefined
          : `${room.name} 360-degree view. Use arrow keys to look around.`
      }
      onPointerDown={(e) => {
        if (staticView) return;
        if (e.target instanceof HTMLElement && e.target.closest("button"))
          return;
        gesture.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = gesture.current;
        if (!p) return;
        rotate((p.x - e.clientX) * 0.18, (e.clientY - p.y) * 0.18);
        gesture.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => {
        gesture.current = null;
      }}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      onKeyDown={(e) => {
        const d: Record<string, [number, number]> = {
          ArrowLeft: [-8, 0],
          ArrowRight: [8, 0],
          ArrowUp: [0, 8],
          ArrowDown: [0, -8],
        };
        if (d[e.key]) {
          e.preventDefault();
          rotate(...d[e.key]);
        }
      }}
    >
      {status === "loading" && <span role="status">Opening panorama…</span>}
      {staticView && (
        <Image
          unoptimized
          className="re-panorama-image"
          width={1200}
          height={600}
          src={room.image}
          alt={`${room.name} panoramic photograph`}
        />
      )}
      {status === "ready" &&
        markers.map((spot, i) => (
          <button
            className="re-hotspot"
            type="button"
            key={spot.room + i}
            style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
            onClick={() => onRoom(spot.room)}
          >
            {names[spot.room]}
          </button>
        ))}
      {!staticView && (
        <div className="re-panorama-tools">
          <button
            type="button"
            aria-label="Zoom in panorama"
            onClick={() => {
              pose.current.fov = Math.max(30, pose.current.fov - 8);
              sceneRef.current?.draw();
            }}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out panorama"
            onClick={() => {
              pose.current.fov = Math.min(105, pose.current.fov + 8);
              sceneRef.current?.draw();
            }}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => {
              setFullscreenError(false);
              void toggleSurfaceFullscreen(holder.current).catch(() =>
                setFullscreenError(true),
              );
            }}
          >
            Full screen
          </button>
          {fullscreenError && (
            <span role="status">Full screen unavailable.</span>
          )}
        </div>
      )}
    </div>
  );
}

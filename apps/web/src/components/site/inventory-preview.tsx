"use client";

import Image from "next/image";
import { StudioIcon } from "../studio-icon";
import { useLayoutEffect, useRef, useState } from "react";

/** Keep the front page lightweight. Pan the actual survey plate using native scrolling. */
export function InventoryPreview() {
  const [zoom, setZoom] = useState(1);
  const view = useRef<HTMLDivElement>(null);
  const center = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = view.current;
    const target = center.current;
    if (!el || !target) return;
    center.current = null;
    // Recenter after the new size is committed, before the browser paints it.
    el.scrollLeft = el.scrollWidth * target.x - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight * target.y - el.clientHeight / 2;
  }, [zoom]);
  function change(next: number) {
    const el = view.current;
    if (!el || next === zoom) return;
    // Preserve the geographic center as the image changes size.
    center.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    };
    setZoom(next);
  }
  return (
    <figure className="inventory-plate">
      <div className="inventory-head">
        <strong><StudioIcon name="map" />Ann Arbor</strong>
        <span>Michigan, US</span>
      </div>
      <div className="plate-scroll" ref={view} tabIndex={zoom > 1 ? 0 : undefined}
        role="region" aria-label="Inventory preview">
        <div className="inventory-map" style={{width: zoom * 100 + "%"}}>
          <Image src="/art/ann-arbor-inventory.webp" width={1440} height={840}
            alt="Ann Arbor street network and surveyed trees, centered on downtown"
            loading="eager" fetchPriority="high" unoptimized />
          <span className="inventory-scale">500 m</span>
        </div>
      </div>
      <figcaption>
        <div className="plate-controls">
          <button disabled={zoom === 1} onClick={() => change(zoom - 0.5)} aria-label="Zoom out of inventory">−</button>
          <button onClick={() => change(1)} aria-label={zoom * 100 + "% · Reset inventory view"}>{zoom * 100}%</button>
          <button disabled={zoom === 2} onClick={() => change(zoom + 0.5)} aria-label="Zoom into inventory">+</button>
        </div>
        <a href="/map-licenses/credits.html">© OpenStreetMap · City of Ann Arbor</a>
      </figcaption>
    </figure>
  );
}

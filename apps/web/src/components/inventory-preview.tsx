"use client";

import Image from "next/image";
import { useRef, useState } from "react";

/** Keep the front page lightweight. Pan the actual survey plate using native scrolling. */
export function InventoryPreview() {
  const [zoom, setZoom] = useState(1);
  const view = useRef<HTMLDivElement>(null);
  function change(next: number) {
    const el = view.current!;
    const x = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
    const y = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
    setZoom(next);
    requestAnimationFrame(() => {
      el.scrollLeft = el.scrollWidth * x - el.clientWidth / 2;
      el.scrollTop = el.scrollHeight * y - el.clientHeight / 2;
    });
  }
  return (
    <figure className="inventory-plate">
      <div className="inventory-head">
        <strong>Ann Arbor, Michigan</strong>
        <div className="plate-controls">
          <button disabled={zoom === 1} onClick={() => change(zoom - 0.5)} aria-label="Zoom out of inventory">−</button>
          <button onClick={() => change(1)} aria-label={zoom * 100 + "% · Reset inventory view"}>{zoom * 100}%</button>
          <button disabled={zoom === 2} onClick={() => change(zoom + 0.5)} aria-label="Zoom into inventory">+</button>
        </div>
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
        <div>Streets and surveyed trees
          <a href="/map-licenses/credits.html">© OpenStreetMap · City of Ann Arbor</a>
        </div>
        <a className="plate-launch" href="/map">Open Explore Map <span aria-hidden="true">↗</span></a>
      </figcaption>
    </figure>
  );
}

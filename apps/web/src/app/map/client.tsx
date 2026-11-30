"use client";

import dynamic from "next/dynamic";

export default dynamic(() => import("@/components/navigation/app"), {
  ssr: false,
  loading: () => (
    <section className="nav-app nav-loading" aria-label="Explore Map">
      <h1>Explore Map</h1>
      <p role="status">Opening the Ann Arbor map…</p>
    </section>
  ),
});

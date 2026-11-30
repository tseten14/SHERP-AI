"use client";

import dynamic from "next/dynamic";

const Simulator = dynamic(() => import("@/features/realworld/simulator"), {
  ssr: false,
  loading: () => (
    <section className="rw-shell rw-loading">
      <h1>Navigation Simulation</h1>
      <p role="status">Opening the simulator…</p>
      <a href="/map">Return to map</a>
    </section>
  ),
});

export default Simulator;

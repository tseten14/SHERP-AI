"use client";

import Link from "next/link";

export default function PageError({ retry }: { retry: () => void }) {
  return (
    <section className="page wrap" role="alert">
      <h1>This view could not load.</h1>
      <div className="hero-actions">
        <button className="button primary" onClick={retry}>
          Try again
        </button>
        <Link className="text-link" href="/">
          Return to SherpAI
        </Link>
      </div>
    </section>
  );
}

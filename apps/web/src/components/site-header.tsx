import Link from "next/link";

export function Wordmark() {
  return (
    <Link className="wordmark" href="/" aria-label="SHERP-AI home">
      <span className="mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      SHERP<span className="wordmark-ai">/ AI</span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Wordmark />
        <nav aria-label="Main navigation">
          <a href="/map">MAP</a>
          <a
            href={
              process.env.NEXT_PUBLIC_NDC_EXPLORER_URL ||
              "http://127.0.0.1:8086"
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            NDC Data Explorer
          </a>
          <Link href="/work">Work</Link>
          <Link href="/capabilities">Capabilities</Link>
          <Link href="/approach">Approach</Link>
          <Link href="/platform">Preview</Link>
        </nav>
        <Link className="button header-pilot" href="/contact">
          Discuss a pilot
        </Link>
      </div>
    </header>
  );
}

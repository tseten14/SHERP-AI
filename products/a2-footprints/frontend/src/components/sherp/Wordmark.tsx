import { Link } from "react-router-dom";

export function Wordmark({ to = "/" }: { to?: string }) {
  return (
    <Link className="wordmark" to={to} aria-label="Back to map workspace">
      <span className="sherp-mark" aria-hidden="true" />
      SHERP<span className="wordmark-ai">/ AI</span>
    </Link>
  );
}
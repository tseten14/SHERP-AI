import { Link } from "react-router-dom";

export function Wordmark({ to = "/" }: { to?: string }) {
  return (
    <Link className="wordmark" to={to} aria-label="SherpAI map workspace">
      <span className="sherp-mark" aria-hidden="true" />
      Sherp<span className="wordmark-ai">AI</span>
    </Link>
  );
}
import Link from "next/link";

export default function NotFound() {
  return (
    <section className="page wrap">
      <p className="eyebrow">404</p>
      <h1>Page unavailable</h1>
      <p className="page-lede">
        Browse the workspace directory to find a current map or analysis tool.
      </p>
      <Link className="button primary" href="/#workspace-heading">
        View workspaces
      </Link>
    </section>
  );
}

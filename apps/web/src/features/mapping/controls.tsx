import type { Page, Provenance } from "./data";
import { PAGE_SIZE, safeLink } from "./data";

export function Pager({
  page,
  change,
}: {
  page?: Page<unknown>;
  change: (offset: number) => void;
}) {
  if (!page || page.total <= page.limit) return null;
  const { offset, limit, total } = page;
  return (
    <div className="mapping-pager">
      <button
        type="button"
        disabled={!offset}
        onClick={() => change(Math.max(0, offset - limit))}
      >
        Previous
      </button>
      <span>
        {offset + 1}–{Math.min(offset + limit, total)} of {total}
      </span>
      <button
        type="button"
        disabled={offset + limit >= total}
        onClick={() => change(offset + limit)}
      >
        Next
      </button>
    </div>
  );
}

export function ProvenanceDetails({ value }: { value: Provenance }) {
  const link = safeLink(value.source_url);
  return (
    <dl className="mapping-details">
      <div>
        <dt>Source</dt>
        <dd>
          {link ? (
            <a href={link} target="_blank" rel="noreferrer">
              {value.source}
            </a>
          ) : (
            value.source
          )}
        </dd>
      </div>
      {value.license && (
        <div>
          <dt>License</dt>
          <dd>{value.license}</dd>
        </div>
      )}
      {value.source_version && (
        <div>
          <dt>Source version</dt>
          <dd>{value.source_version}</dd>
        </div>
      )}
    </dl>
  );
}

export function Activity({
  loading,
  error,
  empty,
  children,
}: {
  loading?: boolean;
  error?: string;
  empty?: string;
  children?: React.ReactNode;
}) {
  if (error)
    return (
      <p className="mapping-message" role="alert">
        {error}
      </p>
    );
  if (loading)
    return (
      <p className="mapping-message" role="status">
        Loading…
      </p>
    );
  return children ?? (empty && <p className="mapping-message">{empty}</p>);
}

export const pageQuery = (offset = 0) => `limit=${PAGE_SIZE}&offset=${offset}`;

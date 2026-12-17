> [!IMPORTANT]
> Preserve published git history. Do not force push, rebase, amend, or squash
> commits that have already been pushed.
>
> The connected editor syncs commits from this branch. Keep pushed commits in
> a working state.

- Keep mapping browser-only and lazily loaded; Leaflet requires browser APIs during initialization.
- Pre-optimize React and lazy workspace dependencies in Vite; late dependency discovery can mix React module generations and crash hooks.
- Route geocoding and driving assessment through server functions; provider requests need centralized validation and timeout handling.
- Store assessments and personal road reports behind owner-scoped RLS; private observations must not leak to other users or alter simulated scores.
- Keep route snapshots with their selected endpoints; saved sample scores need reproducible readback rather than recalculation.
- Keep routing assessment as a deterministic pipeline of candidate generation, feature extraction, profile scoring, scenario transformation, and explanation so comparisons remain reproducible.

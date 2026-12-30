/** In place of a dashboard that is loading: its title, its numbers and its first chart, in grey. */
export const Skeleton = () => (
  <div className="bbd-skeleton" role="status">
    <span className="sr-only">Loading…</span>
    <span aria-hidden="true" />
    <span aria-hidden="true" />
    <span aria-hidden="true" />
  </div>
);

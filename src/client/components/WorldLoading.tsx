/** Shown while the lazily-loaded 3D chunk and scene boot, so the page never looks empty. */
export function WorldLoading() {
  return (
    <div className="world-loading-screen" role="status" aria-live="polite">
      <span className="world-loading-dot" aria-hidden="true" />
      <p>Waking the clearing…</p>
    </div>
  );
}

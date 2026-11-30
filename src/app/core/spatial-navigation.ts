const FOCUSABLE = '[data-focusable]:not([disabled])';

/**
 * Moves focus to the nearest visible `[data-focusable]` element in the direction of the arrow
 * `key`, by on-screen position rather than DOM order (the grid's tab order is not linear).
 * Without a focused candidate it focuses the first one. Returns whether focus moved.
 */
export function spatialNavigate(doc: Document, key: string): boolean {
  const candidates = Array.from(doc.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => element.offsetParent !== null,
  );
  const current = doc.activeElement as HTMLElement | null;
  if (!current || !candidates.includes(current)) {
    candidates[0]?.focus();
    return candidates.length > 0;
  }
  const origin = current.getBoundingClientRect();
  const ox = origin.left + origin.width / 2;
  const oy = origin.top + origin.height / 2;
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const positive = key === 'ArrowRight' || key === 'ArrowDown';
  const nearest = candidates
    .filter((element) => element !== current)
    .map((element) => {
      const rect = element.getBoundingClientRect();
      const dx = rect.left + rect.width / 2 - ox;
      const dy = rect.top + rect.height / 2 - oy;
      const primary = horizontal ? dx : dy;
      const secondary = horizontal ? Math.abs(dy) : Math.abs(dx);
      return { element, primary, score: Math.abs(primary) + secondary * 2.2 };
    })
    .filter((item) => (positive ? item.primary > 4 : item.primary < -4))
    .sort((a, b) => a.score - b.score)[0];
  nearest?.element.focus();
  return nearest !== undefined;
}

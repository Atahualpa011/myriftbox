export function readCardPosition() {
  const top = Math.max(0, window.scrollY);
  if (top === 0) return { top };
  for (const row of document.querySelectorAll('[data-card-position]')) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > 0) return { top, cardId: row.dataset.cardPosition, offset: rect.top };
  }
  return { top };
}

export function restoreCardPosition(position) {
  const anchor = position?.cardId && document.querySelector(`[data-card-position="${CSS.escape(position.cardId)}"]`);
  const top = anchor ? window.scrollY + anchor.getBoundingClientRect().top - position.offset : position?.top ?? 0;
  window.scrollTo(0, top);
}

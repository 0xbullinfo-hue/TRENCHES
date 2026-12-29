export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const candidates = container.querySelectorAll(
    'button, a[href], input, select, textarea, [tabindex]'
  );
  return Array.from(candidates).filter((el) => {
    const disabled =
      el.getAttribute('disabled') !== null ||
      (el as unknown as { disabled?: boolean }).disabled;
    const tabIndex = el.getAttribute('tabindex');
    const isHidden = el.getAttribute('aria-hidden') === 'true';
    if (disabled || isHidden || tabIndex === '-1') return false;
    return true;
  }) as HTMLElement[];
}

export function handleFocusTrapKeyDown(
  e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>,
  container: HTMLElement | null
): void {
  if (e.key !== 'Tab' || !container) return;
  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    e.preventDefault();
    return;
  }
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = typeof document !== 'undefined' ? document.activeElement : null;

  if (e.shiftKey) {
    if (active === first || active === container) {
      e.preventDefault();
      last.focus();
    }
  } else if (active === last || (active && !container.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}

// The rest of the page is inert while a native dialog is open. Wrap Tab
// explicitly on browsers that otherwise move focus into the browser toolbar.
export function showDialog(
  dialog: HTMLDialogElement,
  opener: HTMLElement | null,
  onBackdrop?: () => void,
) {
  function wrapTab(event: KeyboardEvent) {
    if (event.key !== "Tab") return;
    const controls = dialog.querySelectorAll<HTMLElement>("a[href], button:enabled");
    const visible = Array.from(controls).filter(
      (item) => item.tabIndex >= 0 && item.getClientRects().length > 0,
    );
    const [first] = visible;
    const last = visible.at(-1);
    if (event.target !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }

  function dismiss(event: MouseEvent) {
    if (event.target === dialog) onBackdrop?.();
  }

  dialog.showModal();
  dialog.addEventListener("keydown", wrapTab);
  if (onBackdrop) dialog.addEventListener("click", dismiss);
  return () => {
    dialog.removeEventListener("keydown", wrapTab);
    dialog.removeEventListener("click", dismiss);
    dialog.close();
    opener?.focus({ preventScroll: true });
  };
}

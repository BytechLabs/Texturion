type Handler<T> = ((event: T) => void) | undefined;

function keepOpenFor<T extends Event>(bars: string, handler: Handler<T>) {
  return (event: T) => {
    if (event.target instanceof Element && event.target.closest(bars)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
}

export const keepOpenForCallBar = <T extends CustomEvent>(handler?: Handler<T>) => keepOpenFor("[data-call-bar]", handler);

/** Escape on a notice leaves the notice, not what is open under it. */
export const keepOpenForNotices = (handler?: Handler<KeyboardEvent>) => keepOpenFor("[data-sonner-toaster]", handler);

/** A notice is about what was just done in the dialog or panel under it, so Undo leaves that open. */
export const keepOpenForCallsAndNotices = <T extends CustomEvent>(handler?: Handler<T>) =>
  keepOpenFor("[data-call-bar], [data-sonner-toaster]", handler);

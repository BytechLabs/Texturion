type Handler<T> = ((event: T) => void) | undefined;

function keepOpenFor<T extends CustomEvent>(bars: string, handler: Handler<T>) {
  return (event: T) => {
    if (event.target instanceof Element && event.target.closest(bars)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
}

export const keepOpenForCallBar = <T extends CustomEvent>(handler?: Handler<T>) => keepOpenFor("[data-call-bar]", handler);

/** A notice is about what was just done in the dialog or panel under it, so Undo leaves that open. */
export const keepOpenForCallsAndNotices = <T extends CustomEvent>(handler?: Handler<T>) =>
  keepOpenFor("[data-call-bar], [data-sonner-toaster]", handler);

import { useRef } from "react";
import type { FocusEvent } from "react";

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

const WORDS = "textarea, input:is([type=text], [type=email], [type=tel], [type=url], [type=number], [type=password], :not([type]))";

/**
 * What somebody typed in a dialog. A press beside it then leaves it open, and its cross, its own
 * buttons and Escape close it. A search is easily typed again, so it doesn't count.
 */
export function useTypedWords() {
  const before = useRef(new Map<HTMLInputElement | HTMLTextAreaElement, string>());
  return {
    remember: (event: FocusEvent) => {
      const field = event.target;
      const holdsWords = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
      if (!holdsWords || !field.matches(WORDS) || field.role === "combobox" || before.current.has(field)) return;
      before.current.set(field, field.value);
    },
    keepOpen: <T extends CustomEvent>(handler?: Handler<T>) => (event: T) => {
      const isTyped = [...before.current].some(([field, was]) => field.isConnected && field.value !== was);
      if (isTyped) event.preventDefault();
      else handler?.(event);
    },
  };
}

import type { MouseEvent } from "react";

/** For a button that stands where another one stood just before: a double click on that one isn't a yes to this one. */
export function ignoreSecondClick(event: MouseEvent) {
  if (event.detail > 1) event.preventDefault();
}

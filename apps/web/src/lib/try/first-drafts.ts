import { useEffect } from "react";

import { isTrying } from "./host";
import { FIRST } from "./ids";

let shown = false;

/** Lou's drafts wait in the conversation the sample opens in, so a visitor sees what to press. */
export function useFirstDrafts(conversationId: string, isReady: boolean, ask: () => void): void {
  useEffect(() => {
    if (shown || !isReady || conversationId !== FIRST || !isTrying()) return;
    shown = true;
    ask();
  }, [ask, conversationId, isReady]);
}

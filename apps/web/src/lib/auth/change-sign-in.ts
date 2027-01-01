import type { UserAttributes } from "@supabase/supabase-js";
import { useCallback } from "react";

import { useProveBeforeChange } from "@/lib/api/mfa";
import { wantsProof } from "@/lib/auth/messages";
import { getSupabaseBrowser } from "@/lib/supabase/browser";

/**
 * Changes the password or the email address. When the server wants proof first, the app
 * asks for it (lib/api/proof.ts) and the same change goes out once more. Gives back what
 * went wrong, or null.
 */
export function useChangeSignIn() {
  const prove = useProveBeforeChange();
  return useCallback(
    async (change: UserAttributes): Promise<Error | null> => {
      const { auth } = getSupabaseBrowser();
      const { error } = await auth.updateUser(change);
      if (!wantsProof(error)) return error;
      try {
        await prove();
      } catch (error_) {
        return error_ instanceof Error ? error_ : error;
      }
      const again = await auth.updateUser(change);
      return again.error;
    },
    [prove],
  );
}

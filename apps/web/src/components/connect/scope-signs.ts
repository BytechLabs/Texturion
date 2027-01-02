import { Bell, Eye, Pencil, Plus, Send } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { ScopeSign } from "@/lib/connect/scope-lines";

/** The sign in front of a line about what an app can do, the same where it is asked and where it is listed. */
export const SCOPE_SIGNS: Readonly<Record<ScopeSign, LucideIcon>> = {
  see: Eye,
  change: Plus,
  send: Send,
  draft: Pencil,
  told: Bell,
};

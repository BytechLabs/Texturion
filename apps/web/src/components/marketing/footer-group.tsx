"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

/** The same list is always expanded on wide screens and without scripting. */
export function FooterGroup({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <nav aria-label={label} className="frf-group">
      <h2 className="fr-eyebrow text-[color:var(--fr-on-inverse)]">
        <span>{label}</span>
        <button
          type="button"
          className="frf-link group w-full items-center justify-between py-4 text-base"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {label}
          <ChevronDown size={18} className="group-aria-expanded:rotate-180" aria-hidden />
        </button>
      </h2>
      <div id={id} data-open={open}>
        {children}
      </div>
    </nav>
  );
}

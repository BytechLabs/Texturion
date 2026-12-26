"use client";

import {
  CONTACT_IMPORT_SHOW_FEWER_VALUES_KEY,
  contactImportHiddenValuesLabel,
  contactImportShowAllValuesLabel,
  contactImportValueCeilingNote,
} from "@loonext/shared";
import { useState } from "react";

import { WarnBadge } from "@/components/settings/warn-badge";
import { Button } from "@/components/ui/button";
import { SimpleSelect } from "@/components/ui/simple-select";
import type { SimpleSelectOption } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";

const VALUES_BUTTON_CLASS =
  "tap-target rounded-sm underline decoration-muted-foreground/60 underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * One column of a CSV, or one thing on a vCard: its name, an example from the
 * file, and what it is. Nobody can skip "do not call" knowingly without seeing it,
 * so every other value is one press away.
 */
export function ImportAnswerRow({
  name,
  values,
  total,
  question,
  answer,
  options,
  onAnswer,
  isMarked = false,
  children,
}: {
  name: string;
  values: readonly string[];
  /** Distinct values in the file, which can be more than `values` holds. */
  total: number;
  question: string;
  answer: string | null;
  options: readonly SimpleSelectOption[];
  onAnswer: (answer: string) => void;
  /** Says so while there is no answer. For a file where other rows were recognised. */
  isMarked?: boolean;
  /** What the answer means, or why it can't be used. */
  children?: React.ReactNode;
}) {
  const t = useT();
  const [showAll, setShowAll] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <div className="min-w-0 grow-[999] basis-28 space-y-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 text-sm font-medium break-words">{name}</p>
          {isMarked && answer === null && <WarnBadge>{t("contacts.notRecognised")}</WarnBadge>}
        </div>
        <p className="text-xs break-words text-muted-foreground">
          {total === 0 && t("contacts.columnAllBlank")}
          {showAll ? values.join(", ") : values[0]}
          {!showAll && total > 1 && (
            <>
              {" "}
              <button
                type="button"
                aria-expanded={false}
                aria-label={contactImportShowAllValuesLabel(total, t)}
                onClick={() => setShowAll(true)}
                className={VALUES_BUTTON_CLASS}
              >
                {contactImportHiddenValuesLabel(total - 1, t)}
              </button>
            </>
          )}
        </p>
        {showAll && (
          <p className="text-xs text-muted-foreground">
            {total > values.length && <>{contactImportValueCeilingNote(values.length, total, t)} </>}
            <button
              type="button"
              aria-expanded
              onClick={() => setShowAll(false)}
              className={VALUES_BUTTON_CLASS}
            >
              {t(CONTACT_IMPORT_SHOW_FEWER_VALUES_KEY)}
            </button>
          </p>
        )}
      </div>
      <SimpleSelect
        className="w-auto max-w-full min-w-40 grow sm:min-w-52 sm:grow-0"
        ariaLabel={question}
        // No answer is not an option to go back to: there is nothing to post for it.
        value={answer ?? ""}
        placeholder={t("contacts.chooseWhatThisIs")}
        options={options}
        onValueChange={onAnswer}
      />
      {children && <div className="basis-full">{children}</div>}
    </li>
  );
}

/**
 * Skips every row still without an answer, while there are at least two. It goes after
 * the rows, never before them: that is only a fair answer from somebody who has gone
 * past what the file says.
 */
export function SkipRestButton({ left, onSkip }: { left: number; onSkip: () => void }) {
  const t = useT();
  if (left < 2) return null;
  return (
    <Button variant="outline" size="sm" onClick={onSkip} className="justify-self-start">
      {t("contacts.skipTheRest")}
    </Button>
  );
}

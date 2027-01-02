"use client";

import { FRONT_DESK_KINDS, FRONT_DESK_MAX_QUESTIONS, frontDeskProblem } from "@loonext/shared";
import type { FrontDeskKind, FrontDeskProblem } from "@loonext/shared";
import { Plus, X } from "lucide-react";
import { useRef } from "react";

import { AutosaveStatus } from "@/components/settings/autosave-status";
import { CompanySwitchCard } from "@/components/settings/company-switch-row";
import { useKeepsCardOpen } from "@/components/settings/section";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { useUpdateCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import type { AskedQuestion, CompanyView } from "@/lib/api/types";
import { useDebouncedAutosave } from "@/lib/hooks/use-debounced-autosave";
import { withOccurrenceKeys } from "@/lib/utils";

const KIND_KEYS: Record<FrontDeskKind, MessageKey> = {
  address: "settingsMore.frontDeskAddress",
  photo: "settingsMore.frontDeskPhoto",
  name: "settingsMore.frontDeskName",
  other: "settingsMore.frontDeskOther",
};

const PROBLEM_KEYS: Record<FrontDeskProblem, MessageKey> = {
  empty: "apiRefusals.questionEmpty",
  link: "apiRefusals.questionLink",
  field: "apiRefusals.questionField",
  long: "apiRefusals.questionLong",
};

/** Not sent: the field itself says what is wrong with it. */
const CANT_ASK = new Error("a question that can't be asked");

/** What would be asked. A question with no words yet is left out. */
function written(questions: AskedQuestion[]): AskedQuestion[] {
  return questions.map(({ kind, text }) => ({ kind, text: text.trim() })).filter(({ text }) => text !== "");
}

function problemOf(question: AskedQuestion, questions: AskedQuestion[]): FrontDeskProblem | null {
  const problem = frontDeskProblem(question.text);
  return problem === "empty" && written(questions).length > 0 ? null : problem;
}

/** Up to three questions, saved as they are typed. */
function Questions({ company, canEdit }: { company: CompanyView; canEdit: boolean }) {
  const t = useT();
  const update = useUpdateCompany();
  const list = useRef<HTMLUListElement>(null);
  const hasAdded = useRef(false);
  // As text, because two lists that say the same are the same.
  const { draft, setDraft, onBlur, state, error } = useDebouncedAutosave({
    value: JSON.stringify(company.front_desk_effective_questions),
    normalize: (text) => JSON.stringify(written(JSON.parse(text) as AskedQuestion[])),
    save: (text) => {
      const front_desk_questions = JSON.parse(text) as AskedQuestion[];
      const canAsk = front_desk_questions.length > 0 && front_desk_questions.every((question) => frontDeskProblem(question.text) === null);
      return canAsk ? update.mutateAsync({ front_desk_questions }) : Promise.reject(CANT_ASK);
    },
  });
  // Shut, it would take the words that didn't get through with it.
  useKeepsCardOpen(state === "error");
  const questions = JSON.parse(draft) as AskedQuestion[];
  const addable = FRONT_DESK_KINDS.filter((kind) => kind === "other" || !questions.some((question) => question.kind === kind));

  const change = (next: AskedQuestion[]) => setDraft(JSON.stringify(next));
  const retype = (index: number, text: string) =>
    change(questions.map((question, at) => (at === index ? { ...question, text } : question)));

  return (
    <div className="space-y-4">
      <ul ref={list} className="space-y-4 sm:space-y-3">
        {withOccurrenceKeys(questions, ({ kind }) => kind).map(({ item: question, key }, index) => {
          const label = t(KIND_KEYS[question.kind]);
          const problem = problemOf(question, questions);
          return (
            <li key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[7rem_minmax(0,1fr)_auto]">
              <Label htmlFor={`front-desk-${key}`} className="col-span-2 sm:col-span-1">{label}</Label>
              <Textarea
                id={`front-desk-${key}`}
                className="min-h-9 resize-none py-1.5"
                rows={1}
                value={question.text}
                disabled={!canEdit}
                maxLength={1000}
                aria-invalid={problem !== null}
                aria-describedby={problem ? `front-desk-${key}-problem` : undefined}
                onChange={(event) => retype(index, event.target.value.replaceAll("\n", " "))}
                onBlur={() => {
                  const words = company.front_desk_default_texts[question.kind];
                  if (question.text.trim() === "" && words) retype(index, words);
                  onBlur();
                }}
              />
              {questions.length > 1 && canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("settingsMore.frontDeskRemove", { question: question.text || label })}
                  onClick={() => {
                    change(questions.filter((_, at) => at !== index));
                    onBlur();
                  }}
                >
                  <X strokeWidth={1.75} aria-hidden />
                </Button>
              )}
              {problem && (
                <p id={`front-desk-${key}-problem`} role="alert" className="col-span-2 text-sm text-destructive sm:col-start-2">
                  {t(PROBLEM_KEYS[problem])}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {questions.length < FRONT_DESK_MAX_QUESTIONS && canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <Plus strokeWidth={1.75} aria-hidden />
              {t("settingsMore.frontDeskAdd")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(event) => {
              if (!hasAdded.current) return;
              hasAdded.current = false;
              event.preventDefault();
              list.current?.querySelector<HTMLTextAreaElement>("li:last-child textarea")?.focus();
            }}
          >
            {addable.map((kind) => (
              <DropdownMenuItem
                key={kind}
                onSelect={() => {
                  hasAdded.current = true;
                  change([...questions, { kind, text: company.front_desk_default_texts[kind] }]);
                }}
              >
                {t(KIND_KEYS[kind])}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs text-muted-foreground">{t("settingsMore.frontDeskAfter", { thanks: company.front_desk_thanks })}</p>
        <AutosaveStatus state={state} />
      </div>
      {state === "error" && error !== CANT_ASK && (
        <p role="alert" className="text-sm text-destructive">
          {error instanceof ApiError ? error.message : t("settings.saveFailed")}
        </p>
      )}
    </div>
  );
}

/** Whether somebody new is asked what the crew needs to know, and in which words (D301). */
export function FrontDeskCard({ company, canEdit }: { company: CompanyView; canEdit: boolean }) {
  const t = useT();
  return (
    <CompanySwitchCard
      id="front-desk"
      settingKey="front_desk_enabled"
      saved={company.front_desk_enabled}
      onByDefault={false}
      canEdit={canEdit}
      label={t("settingsMore.frontDeskLabel")}
      hint={t("settingsMore.frontDeskBody")}
      summary={company.front_desk_effective_questions.map(({ text }) => text).join(" ")}
    >
      {(on) => on && <Questions company={company} canEdit={canEdit} />}
    </CompanySwitchCard>
  );
}

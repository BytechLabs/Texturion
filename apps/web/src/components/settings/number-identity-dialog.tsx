"use client";

import { copyForContact, resolveLocale } from "@loonext/shared";
import type { MergeFieldToken } from "@loonext/shared";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import {
  customMessage,
  MessageBox,
  useMessageWords,
} from "@/components/settings/auto-message-field";
import { Button } from "@/components/ui/button";
import { CopyablePhoneNumber } from "@/components/ui/copyable-phone-number";
import { ChoiceCards } from "@/components/ui/choice-cards";
import type { ChoiceCard } from "@/components/ui/choice-cards";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ItemRow } from "@/components/ui/item-row";
import { makeTranslate, useT } from "@/i18n/provider";
import type { MessageKey, Translate } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useNumberIdentity, useSetNumberIdentity } from "@/lib/api/numbers";
import { useVoicemailGreetings } from "@/lib/api/voicemail-greetings";
import type { CompanyView, NumberIdentity, NumberIdentityPatch } from "@/lib/api/types";
import { offeredBesideDefault } from "@/lib/default-choice";

/**
 * #307: how one number answers, where it differs from the workspace.
 *
 * One row for each setting, and the row says either that it follows the workspace or what
 * this number has of its own, so what is special about a number is read without opening
 * anything. Pressing a row opens that one setting under it. A choice is saved as it is
 * made. Words are saved with their own button, because callers hear them straight away,
 * and a row with unsaved words stays open.
 */
export function NumberIdentityDialog({
  numberId,
  number,
  open,
  onOpenChange,
}: {
  numberId: string;
  number: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settingsMore.numberIdentityTitle")}</DialogTitle>
          <DialogDescription asChild>
            <div><CopyablePhoneNumber number={number} /></div>
          </DialogDescription>
        </DialogHeader>
        <IdentityRows numberId={numberId} />
      </DialogContent>
    </Dialog>
  );
}

type Row = "label" | "ring" | "seconds" | "afterHours" | "voicemail" | "away" | "missed";

function IdentityRows({ numberId }: { numberId: string }) {
  const t = useT();
  const identity = useNumberIdentity(numberId, true);
  const company = useCompany().data;
  const save = useSetNumberIdentity(numberId);
  // #309: only to put NAMES on the ids the identity already carries.
  const recordings = useVoicemailGreetings(true).data?.data ?? [];
  const [openRow, setOpenRow] = useState<Row | null>(null);
  /** Its own words were chosen and none are saved yet. */
  const [isWriting, setIsWriting] = useState(false);

  if (identity.isPending) {
    return <p className="text-sm text-muted-foreground">{t("settingsMore.loading")}</p>;
  }
  if (!identity.data || !company) {
    return <p className="text-sm text-muted-foreground">{t("settingsMore.numberNotLoaded")}</p>;
  }
  const own = identity.data;
  const same = t("settingsMore.sameAsWorkspace");
  const defaults = defaultWords(company, own.label.value);

  /** Whether it went through. `said` is left out where the row itself shows the change. */
  async function change(patch: NumberIdentityPatch, said?: MessageKey) {
    try {
      await save.mutateAsync(patch);
      if (said) toast.success(t(said));
      return true;
    } catch (error) {
      toast.error(
        error instanceof ApiError ? error.message : t("settingsMore.saveFailedGeneric"),
      );
      return false;
    }
  }
  const row = (key: Row) => ({
    isOpen: openRow === key,
    onToggle: () => setOpenRow(openRow === key ? null : key),
  });
  const choice = { disabled: save.isPending };
  const recording = own.voicemail_greeting_id.inherited
    ? undefined
    : recordings.find(({ id }) => id === own.voicemail_greeting_id.value);
  const hasOwnWords = isWriting || (!recording && !own.voicemail_greeting.inherited);
  const greeting = hasOwnWords ? OWN_WORDS : (recording?.id ?? INHERIT);

  function chooseGreeting(next: string) {
    const needsWords = next === OWN_WORDS && own.voicemail_greeting.inherited;
    setIsWriting(needsWords);
    if (needsWords) return;
    void change({
      voicemail_greeting_id: next === INHERIT || next === OWN_WORDS ? null : next,
      ...(next === INHERIT && { voicemail_greeting: null }),
    });
  }

  return (
    <div className="divide-y divide-border-subtle">
      <WordsRow
        {...row("label")}
        title={t("settingsMore.numberIdentityNameLabel")}
        hint={t("settingsMore.numberIdentityNameHint")}
        field={own.label}
        defaultText={company.name}
        isOneLine
        save={(value, said) => change({ label: value }, said)}
      />
      <SettingRow
        {...row("ring")}
        title={t("settingsMore.numberIdentityRingLabel")}
        value={own.ring_strategy.inherited ? same : t(RING_STRATEGY_LABELS[own.ring_strategy.value])}
      >
        <ChoiceCards
          {...choice}
          ariaLabel={t("settingsMore.numberIdentityRingLabel")}
          value={own.ring_strategy.inherited ? INHERIT : own.ring_strategy.value}
          onChange={(next) =>
            void change({
              ring_strategy:
                next === INHERIT ? null : (next as NumberIdentity["ring_strategy"]["value"]),
            })
          }
          options={inheritableOptions({
            t,
            choices: ["all", "in_turn"] as const,
            field: own.ring_strategy,
            workspace: company.ring_strategy,
            labelOf: (value) => t(RING_STRATEGY_LABELS[value]),
          })}
        />
      </SettingRow>
      <SettingRow
        {...row("seconds")}
        title={t("settingsMore.numberIdentityRingSecondsLabel")}
        value={
          own.ring_seconds.inherited
            ? same
            : t("settingsMore.ringSeconds", { seconds: own.ring_seconds.value })
        }
      >
        <ChoiceCards
          {...choice}
          ariaLabel={t("settingsMore.numberIdentityRingSecondsLabel")}
          value={own.ring_seconds.inherited ? INHERIT : String(own.ring_seconds.value)}
          onChange={(next) =>
            void change({ ring_seconds: next === INHERIT ? null : Number(next) })
          }
          options={inheritableOptions({
            t,
            choices: RING_SECOND_CHOICES,
            field: own.ring_seconds,
            workspace: company.ring_seconds,
            labelOf: (seconds) => t("settingsMore.ringSeconds", { seconds }),
          })}
        />
      </SettingRow>
      <SettingRow
        {...row("afterHours")}
        title={t("settingsMore.numberIdentityAfterHoursLabel")}
        value={
          own.after_hours_calls.inherited ? same : t(AFTER_HOURS_LABELS[own.after_hours_calls.value])
        }
      >
        <ChoiceCards
          {...choice}
          ariaLabel={t("settingsMore.numberIdentityAfterHoursLabel")}
          value={own.after_hours_calls.inherited ? INHERIT : own.after_hours_calls.value}
          onChange={(next) =>
            void change({
              after_hours_calls:
                next === INHERIT ? null : (next as NumberIdentity["after_hours_calls"]["value"]),
            })
          }
          options={inheritableOptions({
            t,
            choices: ["ring_everyone", "on_call_only", "voicemail"] as const,
            field: own.after_hours_calls,
            workspace: company.after_hours_calls,
            labelOf: (value) => t(AFTER_HOURS_LABELS[value]),
          }).map((option) =>
            option.value === "on_call_only"
              ? { ...option, description: t("settings.afterHoursOnCallOnlyDetail") }
              : option,
          )}
        />
      </SettingRow>
      <WordsRow
        {...row("voicemail")}
        title={t("settingsMore.numberIdentityVoicemailLabel")}
        // A recording is what plays, whatever the words are.
        value={recording?.name}
        field={own.voicemail_greeting}
        defaultText={company.voicemail_greeting ?? defaults.greeting}
        save={async (value, said) => {
          const isSaved = await change(
            { voicemail_greeting: value, ...(recording && { voicemail_greeting_id: null }) },
            said,
          );
          if (isSaved) setIsWriting(false);
          return isSaved;
        }}
        before={
          recordings.length > 0 && (
            <ChoiceCards
              {...choice}
              ariaLabel={t("settingsMore.numberIdentityVoicemailLabel")}
              value={greeting}
              onChange={chooseGreeting}
              options={greetingOptions(
                t,
                recordings,
                recording?.id,
                company.voicemail_greeting_id,
              )}
            />
          )
        }
        hasWords={recordings.length === 0 || hasOwnWords}
        // The first choice is the way back.
        hasWayBack={recordings.length === 0}
      />
      <WordsRow
        {...row("away")}
        title={t("settingsMore.numberIdentityAwayLabel")}
        field={own.away_message}
        defaultText={company.away_message ?? defaults.away}
        tokens={["first_name", "business_name"]}
        businessName={own.label.value}
        save={(value, said) => change({ away_message: value }, said)}
      />
      <WordsRow
        {...row("missed")}
        title={t("settingsMore.numberIdentityMctbLabel")}
        value={
          own.mctb_enabled.inherited && own.mctb_message.inherited
            ? undefined
            : t(own.mctb_enabled.value ? "account.on" : "account.off")
        }
        label={t("settingsMore.numberIdentityMctbTextLabel")}
        field={own.mctb_message}
        defaultText={company.mctb_message ?? defaults.missed}
        tokens={["business_name"]}
        businessName={own.label.value}
        save={(value, said) => change({ mctb_message: value }, said)}
        before={
          <ChoiceCards
            {...choice}
            ariaLabel={t("settingsMore.numberIdentityMctbLabel")}
            value={own.mctb_enabled.inherited ? INHERIT : onOff(own.mctb_enabled.value)}
            onChange={(next) =>
              void change({ mctb_enabled: next === INHERIT ? null : next === "on" })
            }
            options={inheritableOptions({
              t,
              choices: ["on", "off"] as const,
              field: { ...own.mctb_enabled, value: onOff(own.mctb_enabled.value) },
              workspace: onOff(company.mctb_enabled),
              labelOf: (value) => t(value === "on" ? "account.on" : "account.off"),
            })}
          />
        }
        hasWords={own.mctb_enabled.value}
      />
    </div>
  );
}

/** One setting: its name, what it is set to, and the setting itself once it is pressed. */
function SettingRow({
  title,
  value,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  value: string;
  isOpen: boolean;
  /** Left out while shutting the row would lose something. */
  onToggle?: () => void;
  children: ReactNode;
}) {
  return (
    <div>
      <ItemRow
        title={title}
        // Open, the setting itself says it.
        detail={!isOpen && <span className="line-clamp-1">{value}</span>}
        isExpanded={isOpen}
        onOpen={onToggle}
      />
      {isOpen && <div className="space-y-3 pt-1 pb-4">{children}</div>}
    </div>
  );
}

const NO_TOKENS: readonly MergeFieldToken[] = [];

/** A setting that is words: a name, a greeting or a text, with what decides about it over it. */
function WordsRow({
  title,
  label = title,
  value,
  hint,
  field,
  defaultText,
  tokens = NO_TOKENS,
  businessName = "",
  isOneLine = false,
  hasWords = true,
  hasWayBack = true,
  before,
  isOpen,
  onToggle,
  save,
}: {
  title: string;
  /** What the box is called, where the row is named after something else. */
  label?: string;
  /** What the row says instead of the words. */
  value?: string;
  hint?: string;
  field: { value: string | null; inherited: boolean };
  /** What a customer gets while this number has no words of its own. */
  defaultText: string;
  tokens?: readonly MergeFieldToken[];
  businessName?: string;
  isOneLine?: boolean;
  /** Whether the words are used as things are set now. */
  hasWords?: boolean;
  /** Whether going back to the workspace's words is offered under them. */
  hasWayBack?: boolean;
  before?: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  save: (value: string | null, said: MessageKey) => Promise<boolean>;
}) {
  const t = useT();
  const hintId = useId();
  const words = useMessageWords(tokens, businessName);
  const current = field.inherited ? defaultText : (field.value ?? defaultText);
  const [draft, setDraft] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const text = draft ?? current;
  const isChanged = hasWords && draft !== null && draft.trim() !== current.trim();

  /** Null goes back to the workspace's words, which is also what an emptied box means. */
  async function send(next: string | null) {
    setIsSaving(true);
    const isSaved = await save(
      next,
      next === null ? "settingsMore.backToWorkspace" : "settingsMore.numberIdentitySaved",
    );
    setIsSaving(false);
    if (isSaved) setDraft(null);
  }

  const shared = {
    "aria-label": label,
    "aria-describedby": hint ? hintId : undefined,
    disabled: isSaving,
  };
  return (
    <SettingRow
      title={title}
      value={value ?? (field.inherited ? t("settingsMore.sameAsWorkspace") : current)}
      isOpen={isOpen || isChanged}
      onToggle={isChanged ? undefined : onToggle}
    >
      {before && <div>{before}</div>}
      {hasWords && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (isChanged) void send(customMessage(text, defaultText));
          }}
        >
          {isOneLine ? (
            <Input {...shared} value={text} onChange={(event) => setDraft(event.target.value)} />
          ) : (
            <MessageBox {...shared} rows={3} value={text} words={words} onChange={setDraft} />
          )}
          {hint && (
            <p id={hintId} className="text-xs text-muted-foreground">
              {hint}
            </p>
          )}
          {isChanged ? (
            <Button type="submit" size="sm" disabled={isSaving}>
              {t("common.save")}
            </Button>
          ) : (
            hasWayBack &&
            !field.inherited && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving}
                onClick={() => void send(null)}
              >
                {t("settingsMore.useWorkspaces")}
              </Button>
            )
          )}
        </form>
      )}
    </SettingRow>
  );
}

/** What a caller or texter gets while neither the number nor the workspace has words. */
function defaultWords(company: CompanyView, name: string) {
  const copy = copyForContact(null, company.locale);
  return {
    // The server's own spoken default (inbound-ring.ts `defaultGreeting`), in the
    // workspace's language: the caller hears it, not the person reading this.
    greeting: makeTranslate(resolveLocale(null, company.locale))(
      "settings.defaultVoicemailGreeting",
      { name },
    ),
    away: copy.awayReply,
    missed: copy.missedCallTextBack,
  };
}

/** The choice that follows the workspace. */
const INHERIT = "__inherit__";
/** The greeting this number has written for itself. */
const OWN_WORDS = "__words__";

const onOff = (isOn: boolean) => (isOn ? "on" : "off");

/** The same four the workspace card offers, so the two never disagree about
 *  what a reasonable ring length is. */
const RING_SECOND_CHOICES = [15, 20, 30, 45];

const AFTER_HOURS_LABELS: Record<
  NumberIdentity["after_hours_calls"]["value"],
  MessageKey
> = {
  ring_everyone: "settingsMore.numberIdentityRingEveryone",
  on_call_only: "settingsMore.numberIdentityOnCallOnly",
  voicemail: "settingsMore.numberIdentityTakeMessage",
};

const RING_STRATEGY_LABELS: Record<NumberIdentity["ring_strategy"]["value"], MessageKey> = {
  all: "settingsMore.numberIdentityRingAll",
  in_turn: "settingsMore.numberIdentityRingInTurn",
};

/**
 * #717: a line's choices for one inherited setting. The inherit choice names
 * what it inherits, and that value is not offered a second time beside it.
 */
function inheritableOptions<T extends string | number>({
  t,
  choices,
  field,
  workspace,
  labelOf,
}: {
  t: Translate;
  choices: readonly T[];
  field: { value: T; inherited: boolean };
  /** From the company; a field that follows the workspace also carries it. */
  workspace: T | undefined;
  labelOf: (value: T) => string;
}): ChoiceCard<string>[] {
  const known = workspace ?? (field.inherited ? field.value : undefined);
  const override = field.inherited ? null : field.value;
  return [
    {
      value: INHERIT,
      label:
        known === undefined
          ? t("settingsMore.sameAsWorkspace")
          : t("settingsMore.sameAsWorkspaceNamed", { value: labelOf(known) }),
    },
    ...choices
      .filter((value) => offeredBesideDefault(value, known, override))
      .map((value) => ({ value: String(value), label: labelOf(value) })),
  ];
}

/**
 * What this number plays: whatever the workspace plays, one of the recordings, or words of
 * its own. The words come last, so their box is right under them.
 */
function greetingOptions(
  t: Translate,
  recordings: { id: string; name: string }[],
  chosen: string | undefined,
  workspaceRecordingId: string | null | undefined,
): ChoiceCard<string>[] {
  const followed = recordings.find((row) => row.id === workspaceRecordingId);
  return [
    {
      value: INHERIT,
      label: followed
        ? t("settingsMore.sameAsWorkspaceNamed", { value: followed.name })
        : t("settingsMore.sameAsWorkspace"),
    },
    ...recordings
      .filter((row) => offeredBesideDefault(row.id, followed?.id, chosen ?? null))
      .map((row) => ({ value: row.id, label: row.name })),
    { value: OWN_WORDS, label: t("settingsMore.numberIdentityOwnGreeting") },
  ];
}

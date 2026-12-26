"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Mic, PhoneOutgoing, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/simple-select";
import { useT } from "@/i18n/provider";
import type { MessageKey } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import {
  formatDuration,
  MAX_GREETING_MS,
  useDeleteGreeting,
  useGreetingCaptureCall,
  useRecordGreeting,
  useVoicemailGreetings,
} from "@/lib/api/voicemail-greetings";
import type { GreetingUse, VoicemailGreeting } from "@/lib/api/voicemail-greetings";

const WORDS: Record<GreetingUse, { record: MessageKey; name: MessageKey; saved: MessageKey }> = {
  voicemail: {
    record: "settingsMore.greetingRecord",
    name: "settingsMore.greetingDefaultName",
    saved: "settingsMore.greetingSaved",
  },
  after_hours: {
    record: "settingsMore.greetingRecordAfterHours",
    name: "settingsMore.greetingDefaultNameAfterHours",
    saved: "settingsMore.greetingSavedAfterHours",
  },
};

/** The server keeps this many for a workspace and refuses the next. */
const MAX_GREETINGS = 25;

/** Long enough to ring for 45 seconds, record two minutes and store the result. */
const CALL_WAIT_MS = 180_000;

interface PhoneCall {
  phase: "form" | "calling";
  name: string;
  to: string;
}

/** `base`, numbered once a recording has it: the server refuses a repeated name. */
export function freeGreetingName(base: string, recordings: { name: string }[]): string {
  const taken = new Set(recordings.map((recording) => recording.name));
  let name = base;
  for (let count = 2; taken.has(name); count += 1) name = `${base} ${count}`;
  return name;
}

/** Nothing can be recorded until one goes. Any of them can, without being put to use first. */
function FullGreetings({ recordings }: { recordings: VoicemailGreeting[] }) {
  const t = useT();
  const remove = useDeleteGreeting();
  const [deleting, setDeleting] = useState<VoicemailGreeting | null>(null);

  function deleteRecording(id: string) {
    setDeleting(null);
    remove.mutate(id, {
      onSuccess: () => toast.success(t("settingsMore.greetingDeleted")),
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError ? cause.message : t("settingsMore.greetingDeleteFailed"),
        ),
    });
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-app-muted">
        {t("apiRefusals.greetingLimit", { count: recordings.length })}
      </p>
      <SimpleSelect
        className="w-full sm:w-80"
        ariaLabel={t("settingsMore.greetingPickToDelete")}
        placeholder={t("settingsMore.greetingPickToDelete")}
        disabled={remove.isPending}
        value=""
        onValueChange={(id) => setDeleting(recordings.find((row) => row.id === id) ?? null)}
        options={recordings.map((row) => ({
          value: row.id,
          label: `${row.name} (${formatDuration(row.duration_ms)})`,
        }))}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("settingsMore.greetingDeleteTitle", { name: deleting?.name ?? "" })}
        description={t("settingsMore.greetingDeleteBody")}
        cancelLabel={t("settingsMore.greetingKeepIt")}
        confirmLabel={t("common.delete")}
        pending={remove.isPending}
        onConfirm={() => deleting && deleteRecording(deleting.id)}
      />
    </div>
  );
}

/**
 * #309: record a greeting in the browser, or over the phone once recording has started
 * or the microphone is blocked. Saving one puts it to
 * work for `useFor` straight away, and only a take that can be played back can be saved.
 */
export function GreetingRecorder({ useFor }: { useFor: GreetingUse }) {
  const t = useT();
  const words = WORDS[useFor];
  const nameId = useId();
  const numberId = useId();
  const { refetch: refetchCompany } = useCompany();
  const record = useRecordGreeting();
  const placeCall = useGreetingCaptureCall();

  const [take, setTake] = useState<{ blob: Blob; url: string; ms: number } | null>(null);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [phoneCall, setPhoneCall] = useState<PhoneCall | null>(null);
  // The recording a call will add. Closing the window does not end the call.
  const [awaitedName, setAwaitedName] = useState<string | null>(null);
  const greetings = useVoicemailGreetings(true, awaitedName ? 5000 : false);
  const recordings = greetings.data?.data;

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);

  const suggestedName = freeGreetingName(t(words.name), recordings ?? []);
  const name = typedName ?? suggestedName;
  // One recording needs no name; a second one has to be told apart from it.
  const hasEarlier = (recordings?.length ?? 0) > 0;

  useEffect(
    () => () => {
      if (take) URL.revokeObjectURL(take.url);
    },
    [take],
  );

  useEffect(() => {
    if (!awaitedName) return;
    const giveUp = setTimeout(() => setAwaitedName(null), CALL_WAIT_MS);
    return () => clearTimeout(giveUp);
  }, [awaitedName]);

  const arrived = recordings?.some((greeting) => greeting.name === awaitedName) ?? false;
  useEffect(() => {
    if (!arrived) return;
    setAwaitedName(null);
    setPhoneCall(null);
    void refetchCompany();
    toast.success(t(words.saved));
  }, [arrived, refetchCompany, t, words]);

  function showError(error: unknown, fallback: MessageKey) {
    toast.error(error instanceof ApiError ? error.message : t(fallback));
  }

  async function start() {
    setMicDenied(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      rec.onstop = () => {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        const blob = new Blob(chunks.current, { type: rec.mimeType });
        setTake({ blob, url: URL.createObjectURL(blob), ms: Date.now() - startedAt.current });
        setRecording(false);
      };
      startedAt.current = Date.now();
      rec.start();
      recorder.current = rec;
      setRecording(true);
    } catch {
      setMicDenied(true);
    }
  }

  function discard() {
    setTake(null);
    setTypedName(null);
  }

  async function save() {
    if (!take) return;
    if (take.ms > MAX_GREETING_MS) {
      toast.error(t("settingsMore.greetingTooLong"));
      return;
    }
    try {
      await record.mutateAsync({
        name: name.trim(),
        blob: take.blob,
        durationMs: take.ms,
        useFor,
      });
      discard();
      toast.success(t(words.saved));
    } catch (error) {
      showError(error, "settingsMore.saveFailedGeneric");
    }
  }

  async function callMe() {
    if (!phoneCall) return;
    const wantedName = phoneCall.name.trim();
    try {
      await placeCall.mutateAsync({ name: wantedName, to: phoneCall.to, useFor });
      setAwaitedName(wantedName);
      setPhoneCall({ ...phoneCall, phase: "calling" });
    } catch (error) {
      showError(error, "settingsMore.greetingCallFailed");
    }
  }

  function phoneField(change: Partial<PhoneCall>) {
    setPhoneCall((current) => current && { ...current, ...change });
  }

  /** Drops what the microphone has so far. */
  function recordByPhone() {
    const rec = recorder.current;
    if (recording && rec) {
      rec.onstop = null;
      rec.stop();
      for (const track of rec.stream.getTracks()) track.stop();
      setRecording(false);
    }
    setMicDenied(false);
    setPhoneCall({ phase: "form", name: suggestedName, to: "" });
  }

  let controls = (
    <Button variant="outline" onClick={() => void start()}>
      <Mic className="size-4" aria-hidden />
      {t(hasEarlier ? "settingsMore.greetingRecordAnother" : words.record)}
    </Button>
  );
  if (recordings && recordings.length >= MAX_GREETINGS && !take && !recording) {
    controls = <FullGreetings recordings={recordings} />;
  } else if (recording) {
    controls = (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="destructive" onClick={() => recorder.current?.stop()}>
          <Square className="size-4" aria-hidden />
          {t("settingsMore.greetingStop")}
        </Button>
        <span role="status" className="text-sm">
          {t("settingsMore.greetingRecordingNow")}
        </span>
      </div>
    );
  } else if (take) {
    controls = (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">
            {t("settingsMore.greetingHearItBack", { length: formatDuration(take.ms) })}
          </p>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the
              speaker is the listener: a caption would repeat their own words. */}
          <audio src={take.url} controls className="w-full" />
        </div>
        {hasEarlier && (
          <div className="space-y-1.5">
            <Label htmlFor={nameId}>{t("settingsMore.greetingNameIt")}</Label>
            <Input
              id={nameId}
              value={name}
              onChange={(event) => setTypedName(event.target.value)}
              maxLength={60}
            />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => void save()}
            disabled={record.isPending || name.trim().length === 0}
          >
            {record.isPending ? t("common.saving") : t("settingsMore.greetingSaveAction")}
          </Button>
          <Button variant="outline" onClick={discard} disabled={record.isPending}>
            {t("settingsMore.greetingRecordAgain")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {controls}
      {micDenied && (
        <p role="alert" className="text-sm text-destructive">
          {t("settingsMore.greetingMicDenied")}
        </p>
      )}
      {(recording || micDenied) && (
        <Button variant="link" className="h-auto p-0" onClick={recordByPhone}>
          {t("settingsMore.greetingRecordByPhone")}
        </Button>
      )}

      <Dialog open={phoneCall !== null} onOpenChange={(open) => !open && setPhoneCall(null)}>
        <DialogContent className="sm:max-w-md">
          {phoneCall?.phase === "calling" ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  {t("settingsMore.greetingCallingNow", { number: phoneCall.to })}
                </DialogTitle>
                <DialogDescription>{t("settingsMore.greetingPhoneSteps")}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPhoneCall(null)}>
                  {t("common.close")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t("settingsMore.greetingRecordByPhone")}</DialogTitle>
                <DialogDescription>{t("settingsMore.greetingPhoneBody")}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor={numberId}>{t("settingsMore.greetingYourNumber")}</Label>
                  <Input
                    id={numberId}
                    type="tel"
                    autoComplete="tel"
                    inputMode="tel"
                    placeholder="(613) 555-0199"
                    value={phoneCall?.to ?? ""}
                    onChange={(event) => phoneField({ to: event.target.value })}
                  />
                </div>
                {hasEarlier && (
                  <div className="space-y-1.5">
                    <Label htmlFor={nameId}>{t("settingsMore.greetingNameIt")}</Label>
                    <Input
                      id={nameId}
                      value={phoneCall?.name ?? ""}
                      maxLength={60}
                      onChange={(event) => phoneField({ name: event.target.value })}
                    />
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setPhoneCall(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  onClick={() => void callMe()}
                  disabled={
                    placeCall.isPending || !phoneCall?.to.trim() || !phoneCall.name.trim()
                  }
                >
                  <PhoneOutgoing className="size-4" aria-hidden />
                  {placeCall.isPending
                    ? t("settingsMore.greetingCalling")
                    : t("settingsMore.greetingCallMe")}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

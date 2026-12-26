/**
 * The conversation on each trade page: that trade's worst minute, in its own
 * words. Names differ per trade, and numbers are in the safe 555-01XX range.
 * `trade-thread.tsx` draws them.
 */

import type { MarketingLocale } from "@/i18n/marketing/footer";
import { cleanersCopy } from "@/i18n/marketing/for-cleaners";
import { contractorsCopy } from "@/i18n/marketing/for-contractors";
import { hvacCopy } from "@/i18n/marketing/for-hvac";
import { landscapersCopy } from "@/i18n/marketing/for-landscapers";
import { plumbersCopy } from "@/i18n/marketing/for-plumbers";
import { salonsCopy } from "@/i18n/marketing/for-salons";
import { keepMarks } from "@/i18n/marketing/public-page";
import { demoClock } from "@/lib/marketing/demo-clock";

export type TradeScriptStatus = "new" | "open" | "waiting" | "closed";

export interface TradeInboundBeat {
  id: string;
  kind: "inbound";
  body: string;
  time: string;
  /** A drawn photo, and what it shows. */
  photo?: { of: "drain" | "thermostat"; label: string };
}

export interface TradeNoteBeat {
  id: string;
  kind: "note";
  /** Teammate who left the internal note. */
  by: string;
  body: string;
  time: string;
}

export interface TradeOutboundBeat {
  id: string;
  kind: "outbound";
  body: string;
  time: string;
}

/**
 * A call in the thread (#129, D36 to D43), same model as the shared
 * thread-demo <CallBeat>. #491: calling ships on every plan and every one of
 * these six threads was made of texts, which is most of why the six highest
 * intent pages on the site read as a texting tool.
 *
 * Each page stages a DIFFERENT half of the calling surface on purpose, so a
 * reader who lands on two of them learns two true things rather than the same
 * one twice: inbound voicemail with the text-back, an inbound call the office
 * answered, an outbound call that went unanswered, and an outbound call that
 * was picked up.
 */
export interface TradeCallBeat {
  id: string;
  kind: "call";
  direction: "inbound" | "outbound";
  outcome: "answered" | "missed" | "voicemail";
  /** Talk time, rendered as the app's "· 4m 12s" tail. Answered calls only. */
  seconds?: number;
  /** D43: the caller left a message, so the player and its words render. */
  voicemail?: { seconds: number; transcript: string };
  /** The automatic text-back fired; the reply is the outbound beat after it. */
  textBack?: boolean;
}

export type TradeBeat =
  | TradeInboundBeat
  | TradeNoteBeat
  | TradeOutboundBeat
  | TradeCallBeat;

export interface TradeScript {
  contact: { name: string; number: string };
  status: TradeScriptStatus;
  /** Who has the conversation, shown in its header. */
  assignee: string;
  beats: TradeBeat[];
}

/** Plumbers: a basement drain at 9:04 PM, answered that evening and booked for 8 AM. */
export const plumbersScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(plumbersCopy(locale));
  return {
  contact: { name: "Marcus T", number: "(647) 555-0121" },
  status: "waiting",
  assignee: "Dale",
  beats: [
    {
      id: "pl-call-1",
      kind: "call",
      direction: "inbound",
      outcome: "missed",
      textBack: true,
    },
    {
      id: "pl-out-0",
      kind: "outbound",
      body: copy.scriptTextBack,
      time: demoClock("9:02 PM", locale),
    },
    {
      id: "pl-in-1",
      kind: "inbound",
      body: copy.scriptInbound,
      photo: { of: "drain", label: copy.scriptPhotoLabel },
      time: demoClock("9:04 PM", locale),
    },
    {
      id: "pl-note-1",
      kind: "note",
      by: "Priya",
      body: copy.scriptNote,
      time: demoClock("9:09 PM", locale),
    },
    {
      id: "pl-out-1",
      kind: "outbound",
      body: copy.scriptQuote,
      time: demoClock("9:14 PM", locale),
    },
    {
      id: "pl-in-2",
      kind: "inbound",
      body: copy.scriptBooked,
      time: demoClock("9:17 PM", locale),
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const PLUMBERS_SCRIPT: TradeScript = plumbersScript("en");

/** HVAC: no heat at 6:48 AM, and a photo that says which part to bring. */
export const hvacScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(hvacCopy(locale));
  return {
  contact: { name: "Greg P", number: "(613) 555-0143" },
  status: "waiting",
  assignee: "Tariq",
  beats: [
    {
      id: "hv-call-1",
      kind: "call",
      direction: "inbound",
      outcome: "missed",
      textBack: true,
    },
    {
      id: "hv-out-0",
      kind: "outbound",
      body: copy.scriptTextBack,
      time: demoClock("6:46 AM", locale),
    },
    {
      id: "hv-in-1",
      kind: "inbound",
      body: copy.scriptInbound,
      photo: { of: "thermostat", label: copy.scriptPhotoLabel },
      time: demoClock("6:48 AM", locale),
    },
    {
      id: "hv-note-1",
      kind: "note",
      by: "Dana",
      body: copy.scriptNote,
      time: demoClock("6:52 AM", locale),
    },
    {
      id: "hv-out-1",
      kind: "outbound",
      body: copy.scriptReply,
      time: demoClock("6:57 AM", locale),
    },
    {
      id: "hv-in-2",
      kind: "inbound",
      body: copy.scriptConfirm,
      time: demoClock("7:01 AM", locale),
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const HVAC_SCRIPT: TradeScript = hvacScript("en");

/** Landscapers: a locked gate at 7:15 AM. Asking for the code brings in another job. */
export const landscapersScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(landscapersCopy(locale));
  return {
  contact: { name: "Diane Alvarez", number: "(905) 555-0164" },
  status: "open",
  assignee: "Sofia",
  beats: [
    {
      id: "ls-call-1",
      kind: "call",
      direction: "outbound",
      outcome: "missed",
    },
    {
      id: "ls-out-1",
      kind: "outbound",
      body: copy.scriptGateAsk,
      time: demoClock("7:15 AM", locale),
    },
    {
      id: "ls-in-1",
      kind: "inbound",
      body: copy.scriptCodeReply,
      time: demoClock("7:19 AM", locale),
    },
    {
      id: "ls-note-1",
      kind: "note",
      by: "Marco",
      body: copy.scriptNote,
      time: demoClock("7:22 AM", locale),
    },
    {
      id: "ls-out-2",
      kind: "outbound",
      body: copy.scriptReply,
      time: demoClock("7:26 AM", locale),
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const LANDSCAPERS_SCRIPT: TradeScript = landscapersScript("en");

/** Cleaners: a new way in at 5:56 PM, and Friday's clean moved to Monday. */
export const cleanersScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(cleanersCopy(locale));
  return {
  contact: { name: "Nadia K", number: "(437) 555-0178" },
  status: "waiting",
  assignee: "Rosa",
  beats: [
    {
      id: "cl-call-1",
      kind: "call",
      direction: "inbound",
      outcome: "answered",
      seconds: 96,
    },
    {
      id: "cl-in-1",
      kind: "inbound",
      body: copy.scriptInbound,
      time: demoClock("5:56 PM", locale),
    },
    {
      id: "cl-note-1",
      kind: "note",
      by: "Elena",
      body: copy.scriptNote,
      time: demoClock("6:03 PM", locale),
    },
    {
      id: "cl-out-1",
      kind: "outbound",
      body: copy.scriptReply,
      time: demoClock("6:10 PM", locale),
    },
    {
      id: "cl-in-2",
      kind: "inbound",
      body: copy.scriptConfirm,
      time: demoClock("6:14 PM", locale),
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const CLEANERS_SCRIPT: TradeScript = cleanersScript("en");

/** Salons: a client running late at 11:20 AM, taken by whoever is free. */
export const salonsScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(salonsCopy(locale));
  return {
  contact: { name: "Bri L", number: "(416) 555-0192" },
  status: "open",
  assignee: "Maya",
  beats: [
    {
      id: "sa-in-1",
      kind: "inbound",
      body: copy.scriptInbound,
      time: demoClock("11:20 AM", locale),
    },
    {
      id: "sa-note-1",
      kind: "note",
      by: "Renee",
      body: copy.scriptNote,
      time: demoClock("11:22 AM", locale),
    },
    {
      id: "sa-out-1",
      kind: "outbound",
      body: copy.scriptReply,
      time: demoClock("11:24 AM", locale),
    },
    {
      id: "sa-in-2",
      kind: "inbound",
      body: copy.scriptThanks,
      time: demoClock("11:26 AM", locale),
    },
    {
      id: "sa-call-1",
      kind: "call",
      direction: "outbound",
      outcome: "answered",
      seconds: 107,
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const SALONS_SCRIPT: TradeScript = salonsScript("en");

/** Contractors: a change at 8:02 AM, priced and approved in writing. */
export const contractorsScript = (
  locale: MarketingLocale = "en",
): TradeScript => {
  const copy = keepMarks(contractorsCopy(locale));
  return {
  contact: { name: "Karen H", number: "(289) 555-0137" },
  status: "open",
  assignee: "Omar",
  beats: [
    {
      id: "co-call-1",
      kind: "call",
      direction: "inbound",
      outcome: "voicemail",
      voicemail: { seconds: 41, transcript: copy.scriptVoicemail },
      textBack: true,
    },
    {
      id: "co-out-0",
      kind: "outbound",
      body: copy.scriptTextBack,
      time: demoClock("7:59 AM", locale),
    },
    {
      id: "co-in-1",
      kind: "inbound",
      body: copy.scriptInbound,
      time: demoClock("8:02 AM", locale),
    },
    {
      id: "co-note-1",
      kind: "note",
      by: "Luis",
      body: copy.scriptNote,
      time: demoClock("8:06 AM", locale),
    },
    {
      id: "co-out-1",
      kind: "outbound",
      body: copy.scriptReply,
      time: demoClock("8:11 AM", locale),
    },
    {
      id: "co-in-2",
      kind: "inbound",
      body: copy.scriptApproved,
      time: demoClock("8:15 AM", locale),
    },
  ],
  };
};

/** The English thread, for tests and any English-only surface. */
export const CONTRACTORS_SCRIPT: TradeScript = contractorsScript("en");

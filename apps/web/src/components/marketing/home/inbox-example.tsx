"use client";

import { ArrowRight, ArrowUpRight, ChevronRight, LockKeyhole, PhoneIncoming } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { InboxWords } from "@/i18n/marketing/inbox-example";
import { LouIcon } from "@/components/ui/lou-icon";
import { CustomerPhoto } from "../customer-photo";
import { Device } from "../hero/device";
import { PhoneArt } from "../phone-art";
import { onHandoff } from "./handoff";
import styles from "./inbox.module.css";

type Thread = InboxWords["threads"][number];

function Message({ thread }: { thread: Thread }) {
  return (
    <div className={styles.question} data-beat="1">
      {thread.photo && <CustomerPhoto photo={thread.photo} className={styles.photo} />}
      <p>{thread.message}</p>
    </div>
  );
}

function Team({ words, thread }: { words: InboxWords; thread: Thread }) {
  return (
    <div className={styles.history}>
      <div className={styles.event} data-beat="0">
        <PhoneIncoming size={16} strokeWidth={1.7} aria-hidden />
        {words.answered}
      </div>
      <Message thread={thread} />
      <div className={styles.sent} data-beat="2">
        <strong>Alex</strong>
        <p>{thread.reply}</p>
      </div>
      <div className={styles.note} data-beat="3">
        <strong>
          <LockKeyhole size={14} strokeWidth={1.8} aria-hidden />
          {words.note}
        </strong>
        <p>{thread.note}</p>
      </div>
      <div className={styles.sent} data-beat="4">
        <strong>Sam</strong>
        <p>{thread.handoff}</p>
      </div>
    </div>
  );
}

export function InboxExample({
  words,
  louHref,
  children,
}: {
  words: InboxWords;
  louHref: string;
  children: ReactNode;
}) {
  const id = useId();
  const [demo, setDemo] = useState(false);
  const [selected, setSelected] = useState(0);
  const [summary, setSummary] = useState(false);
  const [customer, setCustomer] = useState(false);
  const thread = words.threads[selected];
  const sample = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      onHandoff(sample.current!, () => {
        setDemo(true);
        setSelected(0);
        setCustomer(false);
        setSummary(false);
      }),
    [],
  );

  function toggleExample() {
    const pair = sample.current!;
    const { top } = pair.getBoundingClientRect();
    // A sticky switch can be far away from the start of the conversation.
    if (top < 0 || top > window.innerHeight / 2) {
      pair.closest("#inbox")?.scrollIntoView({ behavior: "instant" });
    }
    setDemo(!demo);
  }

  function switchView(showCustomer: boolean) {
    setCustomer(showCustomer);
    const pair = sample.current!;
    if (pair.getBoundingClientRect().top < -12) {
      pair.scrollIntoView({ behavior: "instant" });
    }
  }

  return (
    <>
      <div className={styles.lead} id="inbox-app" data-demo={demo ? "" : undefined}>
        <h2>{words.title}</h2>
        <div>
          <p>{words.intro}</p>
          <div className={styles.controls}>
            {demo && (
              <div className={styles.views} role="group" aria-label={words.example}>
                <button
                  type="button"
                  aria-pressed={!customer}
                  aria-label={words.team}
                  onClick={() => switchView(false)}
                >
                  {words.teamShort}
                </button>
                <button
                  type="button"
                  aria-pressed={customer}
                  aria-label={words.customer}
                  onClick={() => switchView(true)}
                >
                  {words.customerShort}
                </button>
              </div>
            )}
            <button type="button" className={styles.toggle} aria-controls={id} onClick={toggleExample}>
              {demo ? words.showApp : words.tryInbox}
              <ArrowRight size={19} strokeWidth={1.7} aria-hidden />
            </button>
            <noscript>
              <a className={styles.toggle} href="#inbox">
                {words.example}
                <ArrowRight size={19} strokeWidth={1.7} aria-hidden />
              </a>
              <a className={styles.toggle} href="#inbox-app">
                {words.showApp}
                <ArrowRight size={19} strokeWidth={1.7} aria-hidden />
              </a>
            </noscript>
          </div>
        </div>
      </div>
      <div
        ref={sample}
        id={id}
        className={styles.sample}
        data-customer={customer}
        data-example=""
        data-screens={demo ? undefined : ""}
      >
        <PhoneArt name="inbox-cord" className={styles.cord} />
        <div className={styles.captures}>{children}</div>
        <div className={styles.demo}>
          <div className={`app-scope ${styles.desk}`}>
            <div className={styles.list}>
              <h3>{words.example}</h3>
              <div className={styles.contacts} role="group" aria-label={words.inbox}>
                {words.threads.map((row, index) => (
                  <button
                    key={row.from}
                    type="button"
                    aria-pressed={index === selected}
                    onClick={() => {
                      setSelected(index);
                      setSummary(false);
                    }}
                  >
                    <span className={styles.avatar} aria-hidden="true">
                      {row.from
                        .split(" ")
                        .map((x) => x[0])
                        .join("")}
                    </span>
                    <span>
                      <strong>{row.from}</strong>
                      <small>{row.handoff}</small>
                    </span>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.thread}>
              <div className={styles.header}>
                <div>
                  <h3>{thread.from}</h3>
                  <p>{words.assigned}</p>
                </div>
                <button type="button" aria-expanded={summary} onClick={() => setSummary(!summary)}>
                  <LouIcon size={19} aria-hidden />
                  {summary ? words.back : words.read}
                </button>
              </div>
              <div key={thread.from} aria-live="polite" className={styles.panel}>
                <div aria-hidden={summary}>
                  <Team words={words} thread={thread} />
                </div>
                {summary && (
                  <div className={styles.recap}>
                    <h4>
                      <LouIcon size={30} aria-hidden />
                      {words.summary}
                    </h4>
                    <p>{thread.recap}</p>
                    <Link href={louHref}>
                      {words.lou}
                      <ArrowUpRight size={17} aria-hidden />
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className={styles.outside} aria-label={words.customer} role="group">
            <Device className={styles.mobile}>
              <div className={styles.sms}>
                <div className={styles.from}>
                  <b aria-hidden="true">{words.business[0]}</b>
                  {words.business}
                </div>
                <div className={styles.bubbles} key={thread.from}>
                  <Message thread={thread} />
                  <p data-beat="2">{thread.reply}</p>
                  <p data-beat="4">{thread.handoff}</p>
                </div>
              </div>
            </Device>
          </div>
        </div>
      </div>
    </>
  );
}

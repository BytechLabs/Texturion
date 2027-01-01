"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { SearchExample } from "@/i18n/marketing/inbox-search";

import styles from "./inbox-search.module.css";

function key(text: string) {
  return text.trim().toLowerCase().normalize("NFD").replaceAll(/\p{M}/gu, "");
}

function match(text: string, term: string) {
  const index = key(text).indexOf(term);
  if (!term || index === -1) return text;
  const end = index + term.length;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** Search the three displayed sample conversations entirely in this page. */
export function InboxSearch({ words }: { words: SearchExample }) {
  const [value, setValue] = useState(words.term);
  const [ready, setReady] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => setReady(true), []);
  const term = key(value);
  const results = words.messages.filter(
    ({ name, text }) => key(name).includes(term) || key(text).includes(term),
  );

  return (
    <div className={styles.demo} data-sample-search="">
      <label htmlFor={id}>{words.label}</label>
      <div className={styles.search}>
        <Search aria-hidden strokeWidth={1.65} />
        <input
          ref={input}
          type="search"
          id={id}
          disabled={!ready}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setValue("");
          }}
        />
        {ready && value && (
          <button
            type="button"
            aria-label={words.clear}
            onClick={() => {
              setValue("");
              input.current?.focus();
            }}
          >
            <X aria-hidden strokeWidth={1.5} />
          </button>
        )}
      </div>
      <div className={styles.results} aria-live="polite" aria-atomic="true">
        {results.length === 0 && <p>{words.none}</p>}
        {results.map(({ name, text, date }) => (
          <div key={name} className={styles.message}>
            <div>
              <strong>{match(name, term)}</strong>
              <span>{date}</span>
            </div>
            <p>{match(text, term)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

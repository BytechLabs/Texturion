import type { ReactNode } from "react";

import styles from "./handsets.module.css";

export function Device({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`${styles.device} ${className || ""}`}>
      <div className={styles.edge} />
      <div className={styles.case} />
      <div className={styles.shell}>
        <div className={styles.screen}>
          <div className={styles.status} aria-hidden="true">
            9:41
            <svg viewBox="0 0 69 13" stroke="currentColor" fill="none">
              <path d="M1 8v3M5 6v5M9 4v7M13 2v9" strokeWidth="2.8" strokeLinecap="round" />
              <path
                d="M20 4q7.7-7 16 0l-1.6 1.8Q28 .3 21.6 5.8zM23 7q5-4.5 10 0l-1.5 1.7q-3.5-3-7 0zM26 10q2-2 4 0L28 12Z"
                stroke="none"
                fill="currentColor"
              />
              <rect x="42" y=".75" width="23" height="11" rx="2.8" strokeWidth=".9" />
              <rect fill="currentColor" x="44.1" y="2.8" width="18.8" height="6.9" rx="1.5" stroke="none" />
              <path d="M67 5v3" />
            </svg>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

import { Phone } from "lucide-react";
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { homeCopy } from "@/i18n/marketing/home";
import { inboxExample } from "@/i18n/marketing/inbox-example";

import { Device } from "./device";
import styles from "./handsets.module.css";

// The phones and the caption form one link to the illustrated conversation.
export function Handsets({ locale }: { locale: MarketingLocale }) {
  const copy = homeCopy(locale);
  return (
    <div role="img" aria-label={copy.callPicture} className={styles.phones}>
      <div className={styles.fan} aria-hidden="true" data-fan="">
        {[styles.left, styles.right, styles.front].map((css) => (
          <Device className={css} key={css}>
            <div className={styles.ringing}>
              <div className={styles.name}>{inboxExample[locale].threads[0].from}</div>
              <div className={styles.identity}>
                <svg viewBox="0 0 232 112" fill="none" stroke="currentColor" strokeWidth="26">
                  <circle r="43" cx="56" cy="56" />
                  <circle r="43" cx="176" cy="56" />
                </svg>
                {copy.incoming}
              </div>
              {css === styles.front && (
                <div className={styles.pickUp}>
                  <span>
                    <Phone />
                    {copy.answer}
                  </span>
                  <strong>{copy.pickedUp}</strong>
                </div>
              )}
            </div>
          </Device>
        ))}
      </div>
    </div>
  );
}

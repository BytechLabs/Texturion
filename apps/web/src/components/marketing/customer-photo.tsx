import type { MessagePhoto } from "@/i18n/marketing/inbox-example";
import styles from "./customer-photo.module.css";

// The drawing and the photo convey the same information. Give the frame one
// accessible name so a failed download never squeezes text into a thumbnail.
export function CustomerPhoto({ photo, className }: { photo: MessagePhoto; className: string }) {
  return (
    <span role="img" aria-label={photo.label} className={`${styles.frame} ${styles[photo.of]} ${className}`}>
      <picture>
        <source type="image/avif" srcSet={`/site/${photo.of}.avif`} />
        <img src={`/site/${photo.of}.webp`} width={272} height={272} alt="" loading="lazy" decoding="async" />
      </picture>
    </span>
  );
}

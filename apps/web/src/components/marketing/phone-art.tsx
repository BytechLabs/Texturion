import { clsx } from "clsx";
import styles from "./phone-art.module.css";

// Decorative, transparent renders. The two source sizes are pre-compressed
// so the static worker can serve them directly without an image service.
const dimensions = {
  loop: [1280, 1280],
  turn: [1280, 1280],
  "call-cord": [1280, 1337],
  "key-lou": [660, 660],
  "area-us": [1248, 701],
  "area-ca": [1248, 701],
  "inbox-cord": [1710, 969],
  "key-star": [654, 654],
  "key-hash": [654, 654],
  "cord-ivory": [622, 622],
  "cord-lime": [622, 622],
} as const;

export function PhoneArt({ name, className }: { name: keyof typeof dimensions; className?: string }) {
  const [width, height] = dimensions[name];
  return (
    <picture
      className={clsx(className, name === "key-star" && styles.star, name === "key-hash" && styles.hash)}
    >
      <source type="image/avif" media="(max-width: 45rem)" srcSet={`/site/${name}-sm.avif`} />
      <source type="image/avif" srcSet={`/site/${name}.avif`} />
      <source media="(max-width: 45rem)" srcSet={`/site/${name}-sm.webp`} />
      <img
        className={styles.art}
        src={`/site/${name}.webp`}
        width={width}
        height={height}
        loading="lazy"
        decoding="async"
        fetchPriority="low"
        alt=""
      />
    </picture>
  );
}

import { createLucideIcon } from "lucide-react";

const DOTS = [
  [12, 2.6],
  [18.6, 5.4],
  [21.4, 12],
  [18.6, 18.6],
  [12, 21.4],
  [5.4, 18.6],
  [2.6, 12],
  [5.4, 5.4],
] as const;

/** Lou's mark, the ring of dots `AiOrb` draws, for menus and lists that take an icon. */
export const LouIcon = createLucideIcon(
  "lou",
  DOTS.map(([cx, cy]) => [
    "circle",
    { cx, cy, r: 1.7, fill: "currentColor", stroke: "none", key: `${cx}-${cy}` },
  ]),
);

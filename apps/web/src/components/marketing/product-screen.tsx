import type { MarketingLocale } from "@/i18n/marketing/footer";

import { ScreenViewer } from "./screen-viewer";
import screens from "./screens.json";

type Screen = {
  name: keyof typeof screens;
  alt: string;
  locale: MarketingLocale;
  className?: string;
  priority?: boolean;
};

// Only the selected captures cross the client boundary. scripts/art/screens.mjs
// records the dimensions and small previews with the lossless app images.
export function ProductScreen(props: Screen) {
  return <ScreenViewer {...props} {...screens[props.name]} />;
}

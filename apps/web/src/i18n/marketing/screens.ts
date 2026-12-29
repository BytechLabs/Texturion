import type { MarketingLocale } from "./footer";

const en = {
  view: "Enlarge screenshot",
  close: "Close screenshot",
  zoom: "Zoom in",
  fit: "Fit to screen",
  retry: "Reload screenshot",
  loading: "Loading screenshot…",
};

export const screenControls: Record<MarketingLocale, typeof en> = {
  en,
  "fr-CA": {
    view: "Agrandir la capture d’écran",
    close: "Fermer la capture d’écran",
    zoom: "Faire un zoom avant",
    fit: "Ajuster à l’écran",
    retry: "Recharger la capture",
    loading: "Chargement de la capture…",
  },
};

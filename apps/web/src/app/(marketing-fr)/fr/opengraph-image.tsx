import { homeFr } from "@/i18n/marketing/home";
import { homeShareImage } from "@/lib/marketing/home-share-image";

export const alt = homeFr.shareAlt;
export { shareSize as size } from "@/lib/marketing/home-share-image";
export const contentType = "image/png";

export default function OpengraphImage() {
  return homeShareImage("fr-CA");
}

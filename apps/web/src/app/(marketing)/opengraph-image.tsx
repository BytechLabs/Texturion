import { homeEn } from "@/i18n/marketing/home";
import { homeShareImage } from "@/lib/marketing/home-share-image";

export const alt = homeEn.shareAlt;
export { shareSize as size } from "@/lib/marketing/home-share-image";
export const contentType = "image/png";

export default function OpengraphImage() {
  return homeShareImage("en");
}

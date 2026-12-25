import { redirect } from "next/navigation";

/** Where the away reply was before it joined the other automatic texts. Old links still come here. */
export default function AwayReplySettingsRedirect() {
  redirect("/settings/automatic-texts#away-reply");
}

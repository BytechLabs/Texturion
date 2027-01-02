import type { Metadata } from "next";

import { InertWhileAriaHidden } from "@/components/a11y/inert-while-aria-hidden";
import { PortalScope } from "@/components/shell/portal-scope";
import { ProofPrompt } from "@/components/shell/proof-prompt";
import { EN } from "@/i18n/catalog";
import { golosText } from "@/lib/app/fonts";

import { AppProviders } from "../app-providers";
import { RootDocument, metadata as rootMetadata } from "../root-document";

export { viewport } from "../root-document";

/**
 * The page an app sends somebody to, to be let in (D275). It stands outside
 * the signed-in shell on purpose: one question and nothing else to press, for
 * somebody who may have to sign in first. The page itself sends a visitor
 * without a session to sign in, because only the page can read what the
 * address carries after its `#`.
 *
 * The app's own font and colours, its portal scope for the menus and dialogs,
 * and the one prompt for a code, since letting an app in asks for one.
 */
export const metadata: Metadata = {
  ...rootMetadata,
  title: { default: EN.connect.pageTitle, template: "%s · Loonext" },
  robots: { index: false, follow: false },
};

export default function ConnectLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const scope = `${golosText.variable} app-scope`;
  return (
    <RootDocument>
      <AppProviders showToaster={false}>
        <PortalScope classes={scope} />
        <InertWhileAriaHidden />
        <ProofPrompt />
        <div className={`${scope} min-h-svh bg-app-ground font-sans text-foreground`}>{children}</div>
      </AppProviders>
    </RootDocument>
  );
}

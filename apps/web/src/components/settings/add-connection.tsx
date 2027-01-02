"use client";

import { ChevronLeft } from "lucide-react";
import { useState } from "react";

import type { OfferedApp } from "@loonext/shared";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ItemRow } from "@/components/ui/item-row";
import { useT } from "@/i18n/provider";
import { getApiBaseUrl } from "@/lib/api/client";

/**
 * The address an app that works for one person is given, which is the one the
 * server's own document names. Null where this website was not built against
 * an https server with nothing after its name: an address that would not work
 * is not shown.
 */
export function ourAddressForApps(base = getApiBaseUrl()): string | null {
  if (!URL.canParse(base)) return null;
  const server = new URL(base);
  return server.protocol === "https:" && server.origin === base ? `${base}/mcp` : null;
}

type Offered = readonly Readonly<OfferedApp>[];

/** The apps that can be added here: one that is given our address needs us to have one. */
export function addable(offered: Offered): Offered {
  return ourAddressForApps() === null ? offered.filter(({ works_at }) => works_at !== "mcp") : offered;
}

/**
 * How one app is connected. Every app is connected from its own side: one that
 * works for a person is given our address there, one that works for the
 * company asks for Loonext itself. Either way its maker's page is where it
 * starts, and our Allow page is where it ends.
 */
function HowToConnect({ app, onLeave }: { app: Readonly<OfferedApp>; onLeave: () => void }) {
  const t = useT();
  const address = app.works_at === "mcp" ? ourAddressForApps() : null;
  const isGivenOurAddress = address !== null;
  return (
    <>
      <p className="text-sm">
        {t(isGivenOurAddress ? "connect.addPasteBody" : "connect.addFromAppBody", { app: app.name })}
      </p>
      {address !== null && (
        <code className="block rounded-[var(--app-r-ctrl)] bg-muted px-3 py-2 font-mono text-xs break-all select-all">
          {address}
        </code>
      )}
      {/* An app's name is as long as its maker made it: the words wrap before they leave the button. */}
      <Button asChild className="h-auto min-h-9 py-2 text-center whitespace-normal">
        <a
          href={app.connect_at}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            // A browser that refuses leaves the address on the page, and it can be picked by hand in the other tab.
            if (address !== null) void navigator.clipboard.writeText(address).catch(() => undefined);
            onLeave();
          }}
        >
          {t(isGivenOurAddress ? "connect.addPasteAction" : "connect.addFromAppAction", { app: app.name })}
        </a>
      </Button>
    </>
  );
}

/**
 * D353: what "Add a connection" opens once there is more than an address to
 * add. The apps we list come first, each opening how it is connected, and the
 * address form is the last row. One dialog: a row changes what it shows.
 */
export function AddConnectionDialog({
  open,
  onOpenChange,
  offered,
  addressLimit,
  onAddress,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offered: Offered;
  /** Why no more addresses can be added, when none can. */
  addressLimit: string | null;
  onAddress: () => void;
}) {
  const t = useT();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = offered.find(({ id }) => id === pickedId) ?? null;
  const close = (isOpen: boolean) => {
    onOpenChange(isOpen);
    if (!isOpen) setPickedId(null);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
        {/* The way back stands before the title, so both start at the left on a phone too. */}
        <DialogHeader className="flex-row items-center gap-1 text-left">
          {picked && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="-ml-3.5 shrink-0 md:-ml-2"
              aria-label={t("common.back")}
              onClick={() => setPickedId(null)}
            >
              <ChevronLeft strokeWidth={1.75} aria-hidden />
            </Button>
          )}
          <DialogTitle className="min-w-0 pl-0! break-words">{picked?.name ?? t("webhooks.addTitle")}</DialogTitle>
        </DialogHeader>
        {picked ? (
          <HowToConnect app={picked} onLeave={() => close(false)} />
        ) : (
          <div className="divide-y divide-border-subtle">
            {offered.map((app) => (
              <ItemRow key={app.id} title={app.name} onOpen={() => setPickedId(app.id)} />
            ))}
            <ItemRow
              title={t("connect.addAddress")}
              detail={addressLimit}
              // Full, it says why and is nothing to press.
              onOpen={
                addressLimit === null
                  ? () => {
                      close(false);
                      onAddress();
                    }
                  : undefined
              }
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

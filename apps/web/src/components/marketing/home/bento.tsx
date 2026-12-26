import { homeCopy } from '@/i18n/marketing/home';
import type { HomeCopy } from '@/i18n/marketing/home';
import type { MarketingLocale } from "@/i18n/marketing/footer";
import { FrCard, FrSection, PanelFrame } from "@/components/marketing/fr";
import { AppSurface } from "@/components/marketing/thread-demo/app-surface";
import { darkBandScript } from "@/components/marketing/thread-demo/script";
import { StaticThread } from "@/components/marketing/thread-demo/static-thread";

import {
  AssignTrackEmbed,
  NotesEmbed,
  SavedRepliesEmbed,
} from "./bento-embeds";

/**
 * S6 · EVERYTHING A CREW NEEDS. Four cells show the product (app tokens inside
 * PanelFrames, Law 2); calls, tasks and search are the three it can't show
 * small. What the demo above already shows (tags, photos, marking done) is not
 * repeated here. Seven cells close both the two- and three-column grids.
 *
 * id="day" keeps lib/marketing/site.ts HOME_ANCHORS.features honest.
 */

const typographicCells = (
  copy: HomeCopy,
): readonly { title: string; body: string }[] => [
  { title: copy.bentoCallsTitle, body: copy.bentoCallsBody },
  { title: copy.bentoJobTitle, body: copy.bentoJobBody },
  { title: copy.bentoSearchTitle, body: copy.bentoSearchBody },
];

function CellHeader({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <h3 className="fr-h3 text-[color:var(--fr-ink)]">{title}</h3>
      <p className="font-body-mkt mt-2 text-[15px] leading-[1.65] text-[color:var(--fr-ink-70)]">
        {children}
      </p>
    </>
  );
}

export function Bento({ locale = "en" }: { locale?: MarketingLocale } = {}) {
  const copy = homeCopy(locale);
  const TYPOGRAPHIC_CELLS = typographicCells(copy);
  return (
    <FrSection ground="frost" id="day">
      <h2 className="fr-h2 max-w-2xl">
        {copy.bentoTitle}
      </h2>

      {/* grid-cols-1 (minmax(0,1fr)) everywhere: the truncated inbox rows in
          the anchor embeds must never widen the track on small screens. */}
      <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {/* Assign and track (anchor: the real status/assign patterns). */}
        <FrCard className="p-6 md:col-span-2">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
            <div>
              <CellHeader title={copy.bentoAssignTitle}>
                {copy.bentoAssignBody}
              </CellHeader>
            </div>
            <PanelFrame
              ariaLabel={copy.bentoAssignAria}
              embedClassName="rounded-2xl"
            >
              <AppSurface>
                <AssignTrackEmbed locale={locale} />
              </AppSurface>
            </PanelFrame>
          </div>
        </FrCard>

        {/* Built for the truck (anchor: the app's own dark mode in a
            phone frame; the tall cell). */}
        <FrCard className="p-6 lg:row-span-2">
          <CellHeader title={copy.bentoTruckTitle}>
            {copy.bentoPhoneBody}
          </CellHeader>
          <PanelFrame
            phone
            phoneDark
            className="mt-6"
            ariaLabel={copy.bentoTruckAria}
          >
            <AppSurface>
              <StaticThread
                script={darkBandScript(locale)}
                locale={locale}
                framing="phone"
                pushBanner={{
                  title: copy.bentoPushTitle,
                  body: copy.bentoPushBody,
                }}
                bodyClassName="flex flex-col gap-3 px-3 pb-4 pt-14"
              />
            </AppSurface>
          </PanelFrame>
        </FrCard>

        {/* Internal notes (anchor: the amber locked note). */}
        <FrCard className="p-6">
          <CellHeader title={copy.bentoNotesTitle}>
            {copy.bentoNotesBody}
          </CellHeader>
          <PanelFrame
            className="mt-5"
            ariaLabel={copy.bentoNotesAria}
            embedClassName="rounded-2xl"
          >
            <AppSurface>
              <NotesEmbed locale={locale} />
            </AppSurface>
          </PanelFrame>
        </FrCard>

        {/* Saved replies (anchor: the "/" picker). */}
        <FrCard className="p-6">
          <CellHeader title={copy.bentoTemplatesTitle}>
            {copy.bentoTemplatesBody}
          </CellHeader>
          <PanelFrame
            className="mt-5"
            ariaLabel={copy.bentoTemplatesAria}
            embedClassName="rounded-2xl"
          >
            <AppSurface>
              <SavedRepliesEmbed locale={locale} />
            </AppSurface>
          </PanelFrame>
        </FrCard>

        {TYPOGRAPHIC_CELLS.map((cell) => (
          <FrCard key={cell.title} className="p-6">
            <CellHeader title={cell.title}>{cell.body}</CellHeader>
          </FrCard>
        ))}
      </div>
    </FrSection>
  );
}

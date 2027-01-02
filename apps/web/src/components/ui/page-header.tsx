import { cn } from "@/lib/utils";

/**
 * #732: every page's header. The title on the left; the page's one main action
 * on the far right, always a filled button with an icon and a verb (New text,
 * New task, New contact, Dial); quieter actions and view switchers between
 * them. The same place and the same look on every page, so somebody who has
 * found "New" once knows where it is everywhere.
 */
export function PageHeader({
  title,
  shown,
  description,
  status,
  views,
  secondary,
  primary,
  picking = false,
  className,
}: {
  title: string;
  /** What the list shows, as a menu in the title's place. The title itself is then only spoken. */
  shown?: React.ReactNode;
  /** One line under the title saying what the page is for, or how things stand. */
  description?: React.ReactNode;
  /** A small status beside the title, such as whether the phone can ring. */
  status?: React.ReactNode;
  /** A view switcher wide enough to need its own row on a phone. */
  views?: React.ReactNode;
  /** Outline or ghost controls: Scheduled, Export, Import, a view switcher. */
  secondary?: React.ReactNode;
  /** The one main action. Pass a default (filled) Button. */
  primary?: React.ReactNode;
  /** Rows are being picked, so their bar has the main action. The buttons keep their space. */
  picking?: boolean;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <div className="mr-auto min-w-0">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className={shown ? "sr-only" : "min-w-0 break-words text-2xl font-semibold tracking-tight text-app-ink"}>
            {title}
          </h1>
          {shown}
          {status}
        </div>
        {description && <p className="mt-1 text-sm text-app-muted">{description}</p>}
      </div>
      {views && <div className="order-last w-full md:order-none md:w-auto">{views}</div>}
      <div className="contents" style={picking ? { visibility: "hidden" } : undefined}>
        {/* A long name beside them is cut before the buttons go to a second line. */}
        {secondary && <div className={cn("flex items-center gap-2", shown === undefined ? "flex-wrap" : "shrink-0 max-[339px]:gap-0")}>{secondary}</div>}
        {primary}
      </div>
    </header>
  );
}

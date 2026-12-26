import type { Ref } from "react";

import { CircleCheck, TriangleAlert } from "lucide-react";

/**
 * What a marketing form answers with. The palette has no error red, so the two
 * differ in shape: a solid check on open space, a warning triangle in an outline.
 */
export function FormOutcome({
  kind,
  role,
  title,
  body,
  id,
  ref,
}: {
  kind: "sent" | "failed";
  /** "status" once it stands in the form's place, "alert" while the form is still there. */
  role: "status" | "alert";
  title: string;
  body?: string;
  id?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const sent = kind === "sent";
  const Icon = sent ? CircleCheck : TriangleAlert;
  const Title = role === "status" ? "h2" : "p";
  return (
    <div
      ref={ref}
      id={id}
      tabIndex={-1}
      role={role}
      data-outcome={kind}
      className={`flex max-w-xl gap-3 rounded-[10px] text-[color:var(--fr-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--fr-olive)] ${
        sent ? "" : "border-[1.5px] border-[color:var(--fr-ink)] p-4"
      }`}
    >
      <Icon
        aria-hidden
        className={
          sent
            ? "size-7 shrink-0 fill-[var(--fr-green)] text-[color:var(--fr-on-green)]"
            : "size-6 shrink-0"
        }
      />
      <div>
        <Title className={role === "status" ? "fr-h3" : "text-[0.9375rem] leading-6 font-semibold"}>
          {title}
        </Title>
        {body !== undefined && (
          <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-[color:var(--fr-ink-70)]">
            {body}
          </p>
        )}
      </div>
    </div>
  );
}

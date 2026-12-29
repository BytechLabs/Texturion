import { cn } from "@/lib/utils";

export function FrSection({
  ground = "white",
  id,
  className,
  containerClassName,
  bleed = false,
  children,
  as: Tag = "section",
}: {
  ground?: "white" | "frost" | "ink" | "cobalt";
  id?: string;
  className?: string;
  containerClassName?: string;
  bleed?: boolean;
  children: React.ReactNode;
  as?: React.ElementType;
}) {
  const grounds = {
    white: "bg-[color:var(--fr-ground)] text-[color:var(--fr-ink)]",
    frost: "bg-[color:var(--fr-frost)] text-[color:var(--fr-ink)]",
    ink: "bg-[color:var(--fr-inverse)] text-[color:var(--fr-on-inverse)]",
    cobalt: "bg-[color:var(--fr-olive)] text-[color:var(--fr-on-olive)]",
  };
  return (
    <Tag id={id} className={cn(grounds[ground], "py-16 md:py-24", className)}>
      {bleed ? children : <FrContainer className={containerClassName}>{children}</FrContainer>}
    </Tag>
  );
}

export function FrContainer({
  className,
  children,
  as: Tag = "div",
}: {
  className?: string;
  children: React.ReactNode;
  as?: React.ElementType;
}) {
  return <Tag className={cn("fr-width", className)}>{children}</Tag>;
}

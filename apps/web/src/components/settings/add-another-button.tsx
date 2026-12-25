import { Button } from "@/components/ui/button";

/** Adds one more to a list, and says why it can't once the list is full. */
export function AddAnotherButton({
  label,
  limitMessage,
  onClick,
}: {
  label: string;
  /** Set when no more can be added. */
  limitMessage: string | null;
  onClick: () => void;
}) {
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" onClick={onClick} disabled={limitMessage !== null}>
        {label}
      </Button>
      {limitMessage && <p className="text-sm text-muted-foreground">{limitMessage}</p>}
    </div>
  );
}

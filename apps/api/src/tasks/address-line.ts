export interface TaskAddress {
  addr_street: string | null;
  addr_unit: string | null;
  addr_city: string | null;
  addr_state: string | null;
  addr_postal_code: string | null;
}

/** One line, in the order somebody would write it on an envelope. */
export function addressLine(task: TaskAddress): string | undefined {
  const parts = [
    [task.addr_street, task.addr_unit].filter(Boolean).join(" "),
    task.addr_city,
    task.addr_state,
    task.addr_postal_code,
  ].filter((part) => typeof part === "string" && part.length > 0);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

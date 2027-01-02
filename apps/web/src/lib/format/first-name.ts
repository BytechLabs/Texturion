/** What the crew calls somebody, so a row keeps its room for the customer. Undefined without a name. */
export function firstName(name: string | null | undefined): string | undefined {
  return name?.trim().split(/\s+/)[0] || undefined;
}

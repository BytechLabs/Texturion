import type { MessageKey } from "@/i18n/provider";
import type { TaskAddressInput } from "@/lib/api/tasks";
import type { AddressProvenance, Task } from "@/lib/api/types";

export type AddressParts = Omit<TaskAddressInput, "provenance">;

type TaskWithAddress = Pick<
  Task,
  "addr_street" | "addr_unit" | "addr_city" | "addr_state" | "addr_postal_code" | "addr_country"
>;

/** Where an address nobody typed came from. */
export const ADDRESS_SOURCES: Partial<Record<AddressProvenance, MessageKey>> = {
  message: "tasks.addrFromMessage",
  contact: "tasks.addrFromContact",
  company: "tasks.addrFromAreaCode",
};

const POSTAL_CODE = /\s*\b(\d{5}(?:-\d{4})?|[a-z]\d[a-z]\s?\d[a-z]\d)$/i;
const UNIT = /^(?:#|(?:unit|unité|apt|apartment|appartement|app|suite|ste|bureau)[\s.#]+)\s*[\w-]+$/i;
const COUNTRY = /^(?:usa?|u\.s\.a?\.?|united states(?: of america)?|états-unis|canada)$/i;
const STATE_CODE = /^[a-z]{2}$/i;
const STATES = new Set([
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida",
  "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine",
  "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska",
  "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio",
  "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas",
  "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
  "alberta", "british columbia", "manitoba", "new brunswick", "newfoundland and labrador", "nova scotia",
  "ontario", "prince edward island", "quebec", "québec", "saskatchewan", "northwest territories", "nunavut",
  "yukon",
]);

/** "14 Birch Lane, Unit 2, Napa, CA 94559" */
export function addressLine(parts: Partial<AddressParts>): string {
  const region = [parts.state, parts.postal_code].filter(Boolean).join(" ");
  return [parts.street, parts.unit, parts.city, region, parts.country].filter(Boolean).join(", ");
}

export function taskAddressLine(task: TaskWithAddress): string {
  return addressLine({
    street: task.addr_street,
    unit: task.addr_unit,
    city: task.addr_city,
    state: task.addr_state,
    postal_code: task.addr_postal_code,
    country: task.addr_country,
  });
}

/**
 * Splits an address typed on one line, reading from the end. What it can't place
 * stays in the street, so nothing typed is lost.
 */
export function readAddress(line: string): AddressParts | null {
  const rest = line.split(/[,\n]/).map((part) => part.trim()).filter(Boolean);
  if (rest.length === 0) return null;
  const parts: AddressParts = { street: null, unit: null, city: null, state: null, postal_code: null, country: null };
  const last = () => (rest.length > 1 ? (rest.at(-1) ?? "") : "");

  if (COUNTRY.test(last())) parts.country = rest.pop() ?? null;

  const postal = POSTAL_CODE.exec(last());
  if (postal) {
    const [, code] = postal;
    parts.postal_code = code;
    const region = last().slice(0, postal.index).trim();
    rest.pop();
    if (region) rest.push(region);
  }
  // A city can share a state's name, so a full name counts only with a city or postal code beside it.
  const namesState = STATES.has(last().toLowerCase()) && (rest.length > 2 || postal !== null);
  if (STATE_CODE.test(last()) || namesState) {
    parts.state = rest.pop() ?? null;
  } else if (last()) {
    // "Napa CA" has no comma before the state.
    const spaced = /^(.+)\s([A-Z]{2})$/.exec(last());
    if (spaced) {
      const [, city, state] = spaced;
      parts.state = state;
      rest.splice(-1, 1, city);
    }
  }
  if (last() && !UNIT.test(last())) parts.city = rest.pop() ?? null;
  const unit = rest.findIndex((part, index) => index > 0 && UNIT.test(part));
  if (unit > 0) {
    const [found] = rest.splice(unit, 1);
    parts.unit = found;
  }
  parts.street = rest.join(", ");
  return parts;
}

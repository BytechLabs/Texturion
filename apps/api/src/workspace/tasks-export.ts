import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPhone } from "@loonext/shared";
import type { Locale } from "@loonext/shared";

import { resolveActorNames } from "../routes/core/attribution";
import { unwrap } from "../routes/core/http";
import { readAll } from "../routes/core/read-all";
import { addressLine } from "../tasks/address-line";
import type { TaskAddress } from "../tasks/address-line";

const WORDS: Record<Locale, SheetWords> = {
  en: {
    header: [
      "Task", "Customer", "Phone", "Address", "Booked", "Due", "Assigned to", "Priority", "Tags", "Status", "Notes",
    ],
    priorities: { urgent: "Urgent", high: "High" },
    open: "Open",
    done: "Done",
  },
  "fr-CA": {
    header: [
      "Tâche", "Client", "Téléphone", "Adresse", "Planifiée", "Échéance", "Assignée à", "Priorité", "Étiquettes",
      "État", "Notes",
    ],
    priorities: { urgent: "Urgente", high: "Élevée" },
    open: "À faire",
    done: "Terminée",
  },
};

export interface TaskSheetRequest {
  companyId: string;
  locale: Locale;
  timeZone: string;
  /** What `narrow` filters on, as more of the select. */
  embeds: string;
  /** Leaves only the tasks on the reader's list. */
  narrow: <Query>(query: Query) => Query;
}

interface SheetWords {
  header: string[];
  /** The two priorities the app marks. The rest are left blank. */
  priorities: Record<string, string | undefined>;
  open: string;
  done: string;
}

interface TaskRow extends TaskAddress {
  title: string;
  description: string;
  priority: string;
  due_at: string | null;
  due_on: string | null;
  visit_at: string | null;
  done_state: string | null;
  linked_contact: { name: string | null; phone_e164: string } | null;
  thread: { contact_phone_e164: string | null; contact: { name: string | null } | null } | null;
  people: { user_id: string }[];
  labels: { tag: { name: string } | null }[];
}

/**
 * The tasks on a list as spreadsheet rows, the header first: open ones before done ones,
 * and the soonest first. Times are the business's own, written so a spreadsheet reads
 * them as dates.
 */
export async function taskSheet(db: SupabaseClient, request: TaskSheetRequest): Promise<string[][]> {
  const tasks = await readTasks(db, request);
  const names = await resolveActorNames(db, tasks.flatMap((task) => task.people.map((person) => person.user_id)));
  const words = WORDS[request.locale];
  const clock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: request.timeZone,
    dateStyle: "short",
    timeStyle: "short",
  });
  const localTime = (instant: string | null) => (instant ? clock.format(new Date(instant)) : "");

  const rows = tasks.map((task) => {
    const booked = localTime(task.visit_at);
    const due = task.due_on ?? localTime(task.due_at);
    const phone = task.thread?.contact_phone_e164 ?? task.linked_contact?.phone_e164;
    return {
      isDone: task.done_state !== null,
      day: booked || due || "undated",
      cells: [
        task.title,
        task.linked_contact?.name ?? task.thread?.contact?.name ?? "",
        phone ? formatPhone(phone) : "",
        addressLine(task) ?? "",
        booked,
        due,
        task.people.flatMap((person) => names.get(person.user_id) ?? []).toSorted().join(", "),
        words.priorities[task.priority] ?? "",
        task.labels.flatMap((label) => label.tag?.name ?? []).toSorted().join(", "),
        task.done_state === null ? words.open : words.done,
        task.description,
      ],
    };
  });
  rows.sort((a, b) => Number(a.isDone) - Number(b.isDone) || a.day.localeCompare(b.day));
  return [words.header, ...rows.map((row) => row.cells)];
}

function readTasks(db: SupabaseClient, { companyId, embeds, narrow }: TaskSheetRequest): Promise<TaskRow[]> {
  return readAll(async (first, last) => {
    const query = db
      .from("tasks")
      .select(
        `title,description,priority,due_at,due_on,visit_at,done_state:task_done_at,addr_street,addr_unit,addr_city,addr_state,addr_postal_code,linked_contact:contacts!contact_id(name,phone_e164),thread:conversations!conversation_id(contact_phone_e164,contact:contacts!contact_id(name)),people:task_assignees(user_id),labels:task_tags(tag:tags(name))${embeds}`,
      )
      .eq("company_id", companyId)
      .is("deleted_at", null);
    const rows = await narrow(query).order("created_at").order("id").range(first, last);
    return unwrap<unknown>(rows, "task sheet") as TaskRow[];
  });
}

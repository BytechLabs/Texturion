"use client";

import { ASSIGNABLE_ROLES, numberAccessIsChosen, roleHasCapability } from "@loonext/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { copyInviteLink, LinkToCopy } from "@/components/settings/invite-link";
import { NumberLevels } from "@/components/settings/number-levels";
import { withChosen } from "@/components/settings/person-numbers";
import { RoleSelect } from "@/components/settings/role-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Translate } from "@/i18n/provider";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api/error";
import { useNewcomerNumbers } from "@/lib/api/numbers";
import { useCreateInvite } from "@/lib/api/team";
import type { CreatedInvite, Invite } from "@/lib/api/types";

/** The note's cap, as the server has it, so the field stops taking characters instead of being refused. */
const NOTE_MAX = 500;

/** As long as the server lets a name be. */
const NAME_MAX = 80;

/** Shown only near the end: a count from the first letter reads as a word budget. */
const NOTE_COUNTDOWN_FROM = 50;

/** A link is passed around, so it never makes an admin. */
const needsEmail = (invite: { by: "link" | "email"; role: (typeof ASSIGNABLE_ROLES)[number] }) =>
  invite.by === "email" || roleHasCapability(invite.role, "team.manage");

function makeInviteSchema(t: Translate) {
  return z
    .object({
      by: z.enum(["link", "email"]),
      name: z.string().trim(),
      email: z.string().trim(),
      role: z.enum(ASSIGNABLE_ROLES),
      note: z.string().max(NOTE_MAX, t("appShell.teamInviteNoteTooLong", { max: NOTE_MAX })),
    })
    .refine((invite) => !needsEmail(invite) || z.email().safeParse(invite.email).success, {
      path: ["email"],
      error: t("appShell.teamInviteEmailInvalid"),
    })
    .refine((invite) => needsEmail(invite) || invite.name !== "", {
      path: ["name"],
      error: t("appShell.teamInviteNameRequired"),
    });
}
type InviteValues = z.infer<ReturnType<typeof makeInviteSchema>>;

/** The one way to add somebody: a link to text them, or an email. */
export function InviteTeammate() {
  const t = useT();
  const [isOpen, setIsOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  // Read before the window opens, so its rows are all there from the start.
  useNewcomerNumbers("member");
  const close = () => {
    setIsOpen(false);
    setLink(null);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (open ? setIsOpen(true) : close())}>
      <Button type="button" onClick={() => setIsOpen(true)}>
        {t("appShell.teamInvitesTitle")}
      </Button>
      <DialogContent className="sm:max-w-md" {...(link ? {} : { "aria-describedby": undefined })}>
        <DialogHeader className="px-6 sm:pl-0">
          <DialogTitle className="leading-snug">{t("appShell.teamInvitesTitle")}</DialogTitle>
          {link && <DialogDescription>{t("appShell.teamLinkRules")}</DialogDescription>}
        </DialogHeader>
        {link ? <LinkToCopy link={link} onCopied={close} /> : <InviteForm onDone={close} onLink={setLink} />}
      </DialogContent>
    </Dialog>
  );
}

function InviteForm({
  onDone,
  onLink,
}: {
  onDone: () => void;
  /** The browser wouldn't copy the link, so it has to be shown. */
  onLink: (link: string) => void;
}) {
  const t = useT();
  const createInvite = useCreateInvite();
  const schema = useMemo(() => makeInviteSchema(t), [t]);
  const form = useForm<InviteValues>({
    resolver: zodResolver(schema),
    defaultValues: { by: "link", name: "", email: "", role: "member", note: "" },
  });
  const [by, role] = form.watch(["by", "role"]);
  const isEmail = needsEmail({ by, role });
  const canBeLink = !roleHasCapability(role, "team.manage");
  const [chosenNumbers, setChosenNumbers] = useState<Invite["numbers"]>({});
  const [isAddingNote, setIsAddingNote] = useState(false);
  const newcomer = useNewcomerNumbers(role, numberAccessIsChosen(role));
  const numbers = numberAccessIsChosen(role) ? (newcomer.data?.numbers ?? []) : [];

  async function sent(created: CreatedInvite, email: string) {
    if (created.link) {
      if (await copyInviteLink(created.link, t)) onDone();
      else onLink(created.link);
      return;
    }
    onDone();
    if (created.email_sent) {
      toast.success(t("appShell.teamInviteSent", { email }));
      return;
    }
    toast.warning(t("appShell.teamInviteEmailFailed", { email }), {
      duration: 20_000,
      action: {
        label: t("appShell.teamCopyLink"),
        onClick: () => void copyInviteLink(`${window.location.origin}/invite/${created.id}`, t),
      },
    });
  }

  function onSubmit({ name, email, note }: InviteValues) {
    createInvite.mutate(
      {
        email: isEmail ? email : null,
        ...(isEmail ? {} : { name }),
        role,
        note: isEmail && note.trim() !== "" ? note : null,
        ...(numbers.length > 1 && Object.keys(chosenNumbers ?? {}).length > 0 ? { numbers: chosenNumbers } : {}),
      },
      {
        onSuccess: (created) => void sent(created, email),
        onError: (cause) =>
          form.setError("root", {
            message: cause instanceof ApiError ? cause.message : t("appShell.teamInviteSendFailed"),
          }),
      },
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }} className="min-w-0 space-y-5" noValidate>
        {isEmail ? (
          <FormField
            key="email"
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("appShell.teamEmailLabel")}</FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- Pressing "Invite by email" opens this field.
                    autoFocus={by === "email"}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ) : (
          <FormField
            key="name"
            control={form.control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("appShell.teamInviteName")}</FormLabel>
                <FormControl>
                  <Input autoComplete="off" maxLength={NAME_MAX} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
        <FormField
          control={form.control}
          name="role"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("appShell.teamRoleLabel")}</FormLabel>
              <FormControl>
                <RoleSelect value={field.value} onValueChange={(next) => field.onChange(next)} t={t} className="w-full" />
              </FormControl>
            </FormItem>
          )}
        />
        {/* One number is nothing to choose from. */}
        {numbers.length > 1 && (
          <fieldset className="min-w-0">
            <legend className="text-sm font-medium">{t("appShell.teamNumbersAction")}</legend>
            <NumberLevels
              numbers={withChosen(numbers, chosenNumbers)}
              role={role}
              onChange={(numberId, level) => setChosenNumbers((chosen) => ({ ...chosen, [numberId]: level }))}
            />
          </fieldset>
        )}
        {isEmail && !isAddingNote && (
          <button
            type="button"
            aria-expanded={false}
            className="tap-target flex items-center gap-1 text-sm font-medium"
            onClick={() => setIsAddingNote(true)}
          >
            {t("appShell.teamAddNote")}
            <ChevronDown aria-hidden className="size-4 text-muted-foreground" strokeWidth={1.75} />
          </button>
        )}
        {isEmail && isAddingNote && (
          <FormField
            control={form.control}
            name="note"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t("appShell.teamNoteLabel")}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={2}
                    // oxlint-disable-next-line jsx-a11y/no-autofocus -- Pressing "Add a note" opens this field.
                    autoFocus
                    maxLength={NOTE_MAX}
                    {...field}
                  />
                </FormControl>
                <FormDescription aria-live="polite">
                  {t("appShell.teamNoteDescription")}
                  <NoteLeft left={NOTE_MAX - field.value.length} />
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
        )}
        {form.formState.errors.root && (
          <p role="alert" className="text-sm text-destructive">
            {form.formState.errors.root.message}
          </p>
        )}
        {!isEmail && <p className="text-sm text-muted-foreground">{t("appShell.teamLinkRules")}</p>}
        <DialogFooter>
          {canBeLink && (
            <Button
              type="button"
              variant="outline"
              className="sm:mr-auto"
              disabled={createInvite.isPending}
              onClick={() => form.setValue("by", isEmail ? "link" : "email")}
            >
              {t(isEmail ? "appShell.teamUseLink" : "appShell.teamInviteByEmail")}
            </Button>
          )}
          <Button type="submit" disabled={createInvite.isPending}>
            {t(isEmail ? "appShell.teamSendInvite" : "appShell.teamCopyALink")}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function NoteLeft({ left }: { left: number }) {
  const t = useT();
  if (left > NOTE_COUNTDOWN_FROM) return null;
  const unit = t(left === 1 ? "appShell.countCharacterOne" : "appShell.countCharacterMany");
  return (
    <span className="mt-1 block text-xs tabular-nums">
      {t("appShell.teamNoteCharactersLeft", { characters: `${left} ${unit}` })}
    </span>
  );
}

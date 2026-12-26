"use client";

import { ASSIGNABLE_ROLES, avatarInitials, numberAccessIsChosen, roleHasCapability, SELF_DOWNGRADE_ACK } from "@loonext/shared";
import type { AssignableRole } from "@loonext/shared";

import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, ChevronRight, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import {
  GiveUpAccessDialog,
  roleChangeNeedsConfirming,
} from "@/components/settings/give-up-access-dialog";
import { roleLabels, RoleSelect } from "@/components/settings/role-select";
import { OwnershipCard } from "@/components/settings/ownership-card";
import { RemoveMemberDialog } from "@/components/settings/remove-member-dialog";
import { RequireTwoFactorCard } from "@/components/settings/require-two-factor-card";
import { SettingsCard, SettingsPage } from "@/components/settings/section";
import { LoadError } from "@/components/ui/load-error";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { InviteNumbersDialog, MemberAccessDialog, withChosen } from "@/components/settings/member-access-dialog";
import { NumberLevels } from "@/components/settings/number-levels";
import { ApiError } from "@/lib/api/error";
import { useNewcomerNumbers } from "@/lib/api/numbers";
import { useOwnership } from "@/lib/api/ownership";
import {
  useCreateInvite,
  useInvites,
  useMembers,
  useResendInvite,
  useRevokeInvite,
  useUpdateInvite,
  useUpdateMemberRole,
} from "@/lib/api/team";
import type { Invite, Member } from "@/lib/api/types";
import { useActiveCompany } from "@/lib/company/provider";
import { formatTimestamp } from "@/lib/format/time";
import {
  countActiveMembers,
  countPendingInvites,
  seatUsage,
} from "@/lib/settings/seat-line";
import { cn } from "@/lib/utils";

const EMPTY_TEAMMATES: Member[] = [];

function MemberRow({
  member,
  canManage,
  isSelf,
  teammates = EMPTY_TEAMMATES,
}: {
  member: Member;
  canManage: boolean;
  isSelf: boolean;
  /** Who could take over this person's open work (#276). */
  teammates?: Member[];
}) {
  const t = useT();
  const updateRole = useUpdateMemberRole();
  const [confirming, setConfirming] = useState(false);
  // #538: the role this person has asked to give themselves, held until they
  // confirm. Null the rest of the time, which is almost always.
  const [givingUp, setGivingUp] = useState<AssignableRole | null>(null);
  // #348: what this person actually reaches, on demand.
  const [showingAccess, setShowingAccess] = useState(false);
  const name = member.display_name || t("appShell.teamFallbackName");
  const removed = member.deactivated_at !== null;
  const canChange = canManage && !removed;

  function changeRole(role: AssignableRole, acknowledged = false) {
    updateRole.mutate(
      {
        memberId: member.id,
        role,
        ...(acknowledged ? { [SELF_DOWNGRADE_ACK]: true } : {}),
      },
      {
        onError: (cause) =>
          toast.error(
            cause instanceof ApiError
              ? cause.message
              : t("appShell.teamRoleChangeFailed"),
          ),
      },
    );
  }

  return (
    <div className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <Avatar className="size-8">
        <AvatarFallback className="bg-primary/10 text-xs font-medium text-primary">
          {avatarInitials(name)}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">
            {name}
            {isSelf && (
              <span className="text-muted-foreground">
                {" "}
                {t("appShell.teamYouSuffix")}
              </span>
            )}
          </p>
          {removed && (
            <p className="text-xs text-muted-foreground">
              {t("appShell.teamRemovedAgo", {
                when: formatTimestamp(member.deactivated_at!, { style: "long", t }),
              })}
            </p>
          )}
        </div>
        {canChange && member.role !== "owner" ? (
          <RoleSelect
            value={member.role}
            t={t}
            ariaLabel={t("appShell.teamRoleForAria", { name })}
            className="w-40 max-w-full"
            onValueChange={(role) => {
              // #538: an admin who picks a lesser role for themselves loses the
              // ability to change it back, so only that one asks first.
              if (roleChangeNeedsConfirming(isSelf, member.role, role)) {
                setGivingUp(role);
                return;
              }
              changeRole(role);
            }}
            disabled={updateRole.isPending}
          />
        ) : (
          <span className="text-sm text-muted-foreground">
            {roleLabels(t)[member.role]}
          </span>
        )}
      </div>
      {canChange && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("recordMenu.moreActionsFor", { name })}
            >
              <MoreHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {member.role !== "bookkeeper" && (
              <DropdownMenuItem onSelect={() => setShowingAccess(true)}>
                {t("appShell.teamNumbersAction")}
              </DropdownMenuItem>
            )}
            {member.role !== "owner" && !isSelf && (
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                {t("appShell.teamRemoveAction")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canChange && (
        <>
          <MemberAccessDialog
            userId={member.user_id}
            name={name}
            role={member.role}
            open={showingAccess}
            onOpenChange={setShowingAccess}
          />
          <GiveUpAccessDialog
            from={member.role}
            to={givingUp}
            pending={updateRole.isPending}
            onCancel={() => setGivingUp(null)}
            onConfirm={() => {
              const role = givingUp;
              setGivingUp(null);
              if (role) changeRole(role, true);
            }}
          />
          <RemoveMemberDialog
            member={member}
            name={name}
            teammates={teammates}
            open={confirming}
            onOpenChange={setConfirming}
          />
        </>
      )}
    </div>
  );
}

/** Kept for the record and folded away: nothing can be done to somebody who has left. */
function RemovedMembers({ members }: { members: Member[] }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-4 border-t border-border-subtle pt-4">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {t("appShell.teamRemovedHeading")}
        <ChevronDown
          className={cn("transition-transform duration-150", open && "rotate-180")}
          aria-hidden
        />
      </Button>
      <div id={id} hidden={!open} className="mt-4 divide-y divide-border-subtle">
        {members.map((member) => (
          <MemberRow key={member.id} member={member} canManage={false} isSelf={false} />
        ))}
      </div>
    </div>
  );
}

const LINK_ROLES = ASSIGNABLE_ROLES.filter((role) => !roleHasCapability(role, "team.manage"));

function copyInviteLink(link: string, t: Translate) {
  navigator.clipboard
    .writeText(link)
    .then(() => toast.success(t("appShell.teamInviteLinkCopied")))
    .catch(() => toast.error(t("appShell.teamInviteLinkCopyFailed")));
}

function InviteRow({
  invite,
  link,
  onLink,
}: {
  invite: Invite;
  /** The link, right after it was made. Nothing can read it back later. */
  link: string | undefined;
  onLink: (inviteId: string, link: string) => void;
}) {
  const t = useT();
  const resend = useResendInvite();
  const revoke = useRevokeInvite();
  const updateRole = useUpdateInvite();
  const [showingNumbers, setShowingNumbers] = useState(false);
  const busy = resend.isPending || revoke.isPending;
  const isLink = invite.kind === "link";
  const name = isLink ? t("appShell.teamLinkInvite") : invite.email;
  const expired = new Date(invite.expires_at).getTime() <= Date.now();
  const canResend = invite.allowed_actions?.includes("resend") ?? false;
  const canRevoke = invite.allowed_actions?.includes("revoke") ?? true;

  function onResend() {
    resend.mutate(invite.id, {
      onSuccess: (sent) => {
        if (sent.link) onLink(invite.id, sent.link);
        else toast.success(t("appShell.teamInviteResent"));
      },
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("appShell.teamInviteResendFailed"),
        ),
    });
  }

  function onRevoke() {
    revoke.mutate(invite.id, {
      onSuccess: () => toast.success(t("appShell.teamInviteRevoked")),
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError
            ? cause.message
            : t("appShell.teamInviteRevokeFailed"),
        ),
    });
  }

  function changeRole(role: AssignableRole) {
    updateRole.mutate({ inviteId: invite.id, role }, {
      onError: (cause) =>
        toast.error(cause instanceof ApiError ? cause.message : t("appShell.teamInviteRoleFailed")),
    });
  }

  return (
    <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 text-sm font-medium break-words">{name}</p>
          {expired && <Badge variant="secondary">{t("appShell.teamInviteExpired")}</Badge>}
        </div>
        <RoleSelect
          value={invite.role}
          t={t}
          roles={isLink ? LINK_ROLES : undefined}
          ariaLabel={t("appShell.teamRoleForAria", { name })}
          className="mt-1.5 w-40 max-w-full"
          onValueChange={changeRole}
          disabled={busy}
        />
        {link && (
          <div className="mt-3 space-y-2">
            <p className="text-sm">{t("appShell.teamLinkReady")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                readOnly
                value={link}
                aria-label={t("appShell.teamLinkInvite")}
                className="min-w-0 flex-1 basis-48"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button type="button" variant="outline" onClick={() => copyInviteLink(link, t)}>
                {t("appShell.teamCopyLink")}
              </Button>
            </div>
          </div>
        )}
        {/* #521: a note cannot be changed once it is sent, so this is the only
            place the person who wrote it can read it again. */}
        {invite.note && (
          <blockquote className="mt-1.5 max-h-16 overflow-y-auto whitespace-pre-wrap break-words text-sm">
            {invite.note}
          </blockquote>
        )}
      </div>
      {expired && canResend && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={isLink ? undefined : t("appShell.teamResendInviteAria", { email: name })}
          onClick={onResend}
        >
          {t(isLink ? "appShell.teamNewLink" : "appShell.teamResendInvite")}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mt-1"
            disabled={busy}
            aria-label={t("recordMenu.moreActionsFor", { name })}
          >
            <MoreHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!expired && !isLink && (
            <DropdownMenuItem
              onSelect={() => copyInviteLink(`${window.location.origin}/invite/${invite.id}`, t)}
            >
              {t("appShell.teamCopyLink")}
            </DropdownMenuItem>
          )}
          {canResend && !expired && (
            <DropdownMenuItem onSelect={onResend}>
              {t(isLink ? "appShell.teamNewLink" : "appShell.teamResendInvite")}
            </DropdownMenuItem>
          )}
          {!expired && numberAccessIsChosen(invite.role) && (
            <DropdownMenuItem onSelect={() => setShowingNumbers(true)}>
              {t("appShell.teamNumbersAction")}
            </DropdownMenuItem>
          )}
          {canRevoke && (
            <DropdownMenuItem variant="destructive" onSelect={onRevoke}>
              {t("appShell.teamRevoke")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <InviteNumbersDialog invite={invite} name={name} open={showingNumbers} onOpenChange={setShowingNumbers} />
    </div>
  );
}

/**
 * The note's cap, mirroring the column CHECK and the API's zod
 * (apps/api/src/routes/team.ts). Held here so the field simply stops taking
 * characters instead of letting somebody write past the limit and meet a 422.
 */
const NOTE_MAX = 500;

/**
 * How close to the cap the count appears. A counter pinned to the screen reads
 * as a word budget on a field most invites leave empty; one that shows up in
 * the last stretch is the only point at which it is information.
 */
const NOTE_COUNTDOWN_FROM = 50;

/*
 * Mirrors the API invite schema (apps/api/src/routes/team.ts): a real email +
 * one of ASSIGNABLE_ROLES (owner never assignable) + an optional note.
 *
 * A factory rather than a module-level constant, because both messages are
 * COPY — the reader meets them under the field, in the same breath as every
 * other sentence on this page. The cap message was the one that hid: the count
 * is interpolated, so it was invisible to the guard's JSX-text rule for as long
 * as that rule treated an interpolation as a wall.
 */
function makeInviteSchema(t: Translate) {
  return z.object({
    /** Empty makes a link to text them instead. */
    email: z.union([z.literal(""), z.email(t("appShell.teamInviteEmailInvalid"))]),
    role: z.enum(ASSIGNABLE_ROLES),
    /**
     * Optional the whole way down: no minimum, nothing required, and nothing
     * here can hold up an invite that leaves it blank. The cap is the API's,
     * restated so the only route to its 422 is defeating the field's own
     * maxLength.
     */
    note: z
      .string()
      .max(NOTE_MAX, t("appShell.teamInviteNoteTooLong", { max: NOTE_MAX })),
  }).refine((invite) => invite.email !== "" || !roleHasCapability(invite.role, "team.manage"), {
    path: ["email"],
    error: t("appShell.teamAdminNeedsEmail"),
  });
}
type InviteValues = z.infer<ReturnType<typeof makeInviteSchema>>;

/** Invite form + pending list — rendered for owners/admins only (the API 403s members). */
function InvitesSection({ activeMemberCount }: { activeMemberCount: number }) {
  const t = useT();
  const company = useCompany();
  const invites = useInvites();
  const createInvite = useCreateInvite();
  const schema = useMemo(() => makeInviteSchema(t), [t]);
  const form = useForm<InviteValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", role: "member", note: "" },
  });
  const noteLeft = NOTE_MAX - form.watch("note").length;
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [isChoosingNumbers, setIsChoosingNumbers] = useState(false);
  const [chosenNumbers, setChosenNumbers] = useState<Invite["numbers"]>({});
  const role = form.watch("role");
  const newcomer = useNewcomerNumbers(role, numberAccessIsChosen(role));
  // One number is nothing to choose from. It can still be changed on the invite.
  const numbers = numberAccessIsChosen(role) ? (newcomer.data?.numbers ?? []) : [];
  const hasNumbersToChoose = numbers.length > 1;
  const [links, setLinks] = useState<Record<string, string>>({});
  const makesLink = form.watch("email").trim() === "";

  if (invites.isPending || company.isPending) {
    return (
      <SettingsCard id="team-invites" title={t("appShell.teamInvitesTitle")}>
        <Skeleton className="h-16 w-full" />
      </SettingsCard>
    );
  }
  if (invites.isError || company.isError) {
    return (
      <SettingsCard id="team-invites" title={t("appShell.teamInvitesTitle")}>
        <LoadError
          onRetry={() => {
            void invites.refetch();
            void company.refetch();
          }}
        />
      </SettingsCard>
    );
  }

  const now = new Date();
  const outstanding = invites.data.data.filter((invite) =>
    invite.accepted_at === null && invite.revoked_at === null,
  );
  const seats = seatUsage(
    activeMemberCount,
    countPendingInvites(invites.data.data, now),
    company.data.plan,
    // #392: the server's number wins. The local formula is the fallback for a
    // client that has never loaded — a client copy HIGHER than the API's tells
    // an owner they have room and then the invite 409s, at the exact moment
    // they are trying to grow.
    company.data.seat_limit,
  );

  function showLink(inviteId: string, link: string) {
    setLinks((shown) => ({ ...shown, [inviteId]: link }));
  }

  function onSubmit(values: InviteValues) {
    createInvite.mutate(
      {
        ...values,
        email: values.email || null,
        // Blank is no note. The server normalises whitespace to null as well,
        // but sending "" would have this client claiming somebody wrote an
        // empty string, which is a different thing from writing nothing.
        note: values.note.trim() === "" ? null : values.note,
        ...(hasNumbersToChoose && isChoosingNumbers ? { numbers: chosenNumbers } : {}),
      },
      {
        onSuccess: (created) => {
          form.reset({ email: "", role: "member", note: "" });
          setIsAddingNote(false);
          setIsChoosingNumbers(false);
          setChosenNumbers({});
          if (created.link) {
            showLink(created.id, created.link);
          } else if (created.email_sent) {
            toast.success(
              t("appShell.teamInviteSent", { email: values.email }),
            );
          } else {
            toast.warning(
              t("appShell.teamInviteEmailFailed", { email: values.email }),
              {
                duration: 20_000,
                action: {
                  label: t("appShell.teamCopyLink"),
                  onClick: () => copyInviteLink(`${window.location.origin}/invite/${created.id}`, t),
                },
              },
            );
          }
        },
        onError: (cause) =>
          form.setError("root", {
            message:
              cause instanceof ApiError
                ? cause.message
                : t("appShell.teamInviteSendFailed"),
          }),
      },
    );
  }

  return (
    <SettingsCard id="team-invites" title={t("appShell.teamInvitesTitle")}>
      {seats.full ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            {t(seats.canUpgrade ? "appShell.teamSeatsFull" : "appShell.teamSeatsFullTopPlan", {
              limit: seats.limit,
            })}
          </p>
          {seats.canUpgrade && (
            <Button asChild size="sm" variant="outline">
              <Link href="/settings/billing?reason=seats">
                {t("appShell.teamSeePlans")}
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            </Button>
          )}
        </div>
      ) : (
        <Form {...form}>
          <form
            onSubmit={(event) => { void form.handleSubmit(onSubmit)(event); }}
            className="space-y-4"
            noValidate
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-3">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormLabel>{t("appShell.teamEmailLabel")}</FormLabel>
                    <FormControl>
                      <Input type="email" inputMode="email" autoComplete="off" {...field} />
                    </FormControl>
                    <FormDescription>{t("appShell.teamEmailHint")}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("appShell.teamRoleLabel")}</FormLabel>
                    <FormControl>
                      <RoleSelect
                        value={field.value}
                        onValueChange={(value) => field.onChange(value)}
                        t={t}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {isAddingNote && (
              <FormField
                control={form.control}
                name="note"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("appShell.teamNoteLabel")}</FormLabel>
                    <FormControl>
                      <Textarea
                        rows={2}
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- The "Add a note" button opens this field.
                        autoFocus
                        maxLength={NOTE_MAX}
                        placeholder={t("appShell.teamNotePlaceholder")}
                        {...field}
                      />
                    </FormControl>
                    {/* The count sits inside the description because that is the
                        one element the field points at with aria-describedby. */}
                    <FormDescription aria-live="polite">
                      {t("appShell.teamNoteDescription")}
                      {noteLeft <= NOTE_COUNTDOWN_FROM && (
                        <span className="mt-1 block text-xs tabular-nums">
                          {t("appShell.teamNoteCharactersLeft", {
                            characters: `${noteLeft} ${
                              t(noteLeft === 1 ? "appShell.countCharacterOne" : "appShell.countCharacterMany")
                            }`,
                          })}
                        </span>
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {hasNumbersToChoose && isChoosingNumbers && (
              <fieldset>
                <legend className="text-sm font-medium">{t("appShell.teamNumbersAction")}</legend>
                <NumberLevels
                  numbers={withChosen(numbers, chosenNumbers)}
                  role={role}
                  onChange={(numberId, level) => setChosenNumbers((chosen) => ({ ...chosen, [numberId]: level }))}
                />
              </fieldset>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {hasNumbersToChoose && !isChoosingNumbers && (
                <Button type="button" variant="outline" onClick={() => setIsChoosingNumbers(true)}>
                  {t("appShell.teamChooseNumbers")}
                </Button>
              )}
              {!isAddingNote && (
                <Button type="button" variant="outline" onClick={() => setIsAddingNote(true)}>
                  {t("appShell.teamAddNote")}
                </Button>
              )}
              <Button type="submit" disabled={createInvite.isPending}>
                {createInvite.isPending
                  ? t("appShell.teamSendingInvite")
                  : t(makesLink ? "appShell.teamMakeLink" : "appShell.teamInviteAction")}
              </Button>
            </div>
            {form.formState.errors.root && (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.root.message}
              </p>
            )}
          </form>
        </Form>
      )}
      {outstanding.length > 0 && (
        <div className="mt-5 border-t border-border-subtle pt-5">
          <h3 className="mb-3 text-sm font-medium text-muted-foreground">
            {t("appShell.teamPendingHeading")}
          </h3>
          <div className="divide-y divide-border-subtle">
            {outstanding.map((invite) => (
              <InviteRow key={invite.id} invite={invite} link={links[invite.id]} onLink={showLink} />
            ))}
          </div>
        </div>
      )}
    </SettingsCard>
  );
}

export default function TeamSettingsPage() {
  const t = useT();
  const { role, userId } = useActiveCompany();
  const members = useMembers();
  // #314: the workspace's two-factor policy lives on the company view, so the
  // owner's control reads its current state from the same place every client
  // reads the deadline from.
  const company = useCompany();
  // #315: the capability, not the two role names. Since #286 opened this page
  // to every role, this boolean is the only thing between a member and a row
  // of controls that would fail at the server — it has to answer the same
  // question `requireCapability("team.manage")` answers there.
  const canManage = roleHasCapability(role, "team.manage");

  const active = members.data?.data.filter((m) => m.deactivated_at === null);
  const removed = members.data?.data.filter((m) => m.deactivated_at !== null);

  // Shown to everybody, a plain member included: a colleague is often the first
  // to notice a handover that is wrong (#332).
  const ownership = <OwnershipCard members={members.data?.data ?? []} />;
  const isChangingHands = useOwnership().data?.pending != null;

  return (
    <SettingsPage title={t("appShell.teamTitle")}>
      <div className="space-y-6">
        {members.isPending ? (
          <div className="space-y-6" aria-label={t("appShell.teamLoading")}>
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-48 w-full rounded-lg" />
          </div>
        ) : (members.isError ? (
          <LoadError onRetry={() => void members.refetch()} />
        ) : (
          <>
            {isChangingHands && ownership}
            <SettingsCard id="team-members" title={t("appShell.teamMembersTitle")}>
              <div className="divide-y divide-border-subtle">
                {active?.map((member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    canManage={canManage}
                    isSelf={member.user_id === userId}
                    teammates={
                      active?.filter((mate) => mate.id !== member.id) ?? []
                    }
                  />
                ))}
              </div>
              {removed && removed.length > 0 && <RemovedMembers members={removed} />}
            </SettingsCard>
            {canManage ? (
              <InvitesSection activeMemberCount={countActiveMembers(active ?? [])} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("appShell.teamOwnersOnly")}
              </p>
            )}
            {!isChangingHands && ownership}
            {/* #314: a crew-wide security policy sits with the crew, and
                only the owner can set one. */}
            {role === "owner" && (
              <RequireTwoFactorCard
                required={company.data?.mfa_required_at != null}
                graceUntil={company.data?.mfa_grace_until ?? null}
                ownerHasIt={company.data?.mfa_setup?.enrolled ?? true}
                progress={company.data?.mfa_setup?.team}
              />
            )}
          </>
        ))}
      </div>
    </SettingsPage>
  );
}

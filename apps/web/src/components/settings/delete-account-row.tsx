"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { SettingRow } from "@/components/settings/setting-row";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/provider";
import { useAccountDeletionPreview, useDeleteAccount } from "@/lib/api/account";
import { ApiError } from "@/lib/api/error";
import { useMe } from "@/lib/api/me";
import { endSessionOnThisDevice } from "@/lib/auth/end-session";
import { useActiveCompany } from "@/lib/company/provider";

/** Deleting your own account (#346). An owner first hands over or closes what they own. */
export function DeleteAccountRow() {
  const t = useT();
  const { role } = useActiveCompany();
  const me = useMe();
  const [open, setOpen] = useState(false);

  if (!me.data) return null;
  const owned = me.data.memberships.filter((membership) => membership.role === "owner");

  if (owned.length > 0) {
    const workspaces = new Intl.ListFormat(t.locale).format(owned.map(({ name }) => name));
    return (
      <SettingRow
        id="delete-account"
        label={t("account.yourAccount")}
        hint={t(owned.length === 1 ? "account.ownsOne" : "account.ownsMany", { workspaces })}
      >
        {role === "owner" && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/team#ownership">{t("account.changeOwner")}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/workspace#close-workspace">{t("account.closeWorkspace")}</Link>
            </Button>
          </div>
        )}
      </SettingRow>
    );
  }

  return (
    <SettingRow
      id="delete-account"
      label={t("account.yourAccount")}
      hint={t("account.deleteHint")}
      control={
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          onClick={() => setOpen(true)}
        >
          {t("account.deleteAccount")}
        </Button>
      }
    >
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <DeleteAccountDialog onClose={() => setOpen(false)} />}
      </Dialog>
    </SettingRow>
  );
}

function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const preview = useAccountDeletionPreview(true);
  const remove = useDeleteAccount();
  const [typed, setTyped] = useState("");
  const word = t("account.deleteWord");
  const confirmed = typed.trim().toLowerCase() === word;
  const hasNoOpenWork =
    preview.data && preview.data.open_conversations + preview.data.open_tasks === 0;

  function confirm() {
    remove.mutate(undefined, {
      onSuccess: () => {
        void endSessionOnThisDevice(null).then(() => {
          toast.success(t("settings.deleteAccountDone"));
          router.replace("/login");
        });
      },
      onError: (cause) =>
        toast.error(
          cause instanceof ApiError ? cause.message : t("settings.deleteAccountFailed"),
        ),
    });
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t("account.deleteTitle")}</DialogTitle>
        <DialogDescription asChild>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>{t("account.deleteSignedOut")}</li>
            {!hasNoOpenWork && <li>{t("account.deleteWorkGoesBack")}</li>}
            {/* Somebody deleting their account may expect their texts to go too. */}
            <li>{t("account.deleteRecordStays")}</li>
            {/* #371: said here because nobody is signed in afterwards to read it. */}
            <li>{t("account.deleteEmail")}</li>
          </ul>
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="delete-account-confirm">
          {t("settings.typeToConfirm", { text: word })}
        </Label>
        <Input
          id="delete-account-confirm"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="destructive"
          disabled={!confirmed || remove.isPending}
          onClick={confirm}
        >
          {remove.isPending ? t("settings.deleteAccountDeleting") : t("account.deleteAccount")}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

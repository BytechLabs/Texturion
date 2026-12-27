"use client";

import { MERGE_FIELD_TOKENS, messageInBox } from "@loonext/shared";
import { ListSkeleton } from "@/components/ui/list-skeleton";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useMessageWords } from "@/components/settings/auto-message-field";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SettingsPage } from "@/components/settings/section";
import { ItemRow } from "@/components/ui/item-row";
import { LoadError } from "@/components/ui/load-error";
import { cn } from "@/lib/utils";
import { SECTION_LABEL_CLASS } from "@/components/ui/section-label";
import { TagManagementCard } from "@/components/settings/tag-management-card";
import { Button } from "@/components/ui/button";
import { useActiveCompany } from "@/lib/company/provider";
import { useT } from "@/i18n/provider";
import { useCompany } from "@/lib/api/companies";
import { ApiError } from "@/lib/api/error";
import { useDeleteTemplate, useTemplates } from "@/lib/api/templates";
import type { Template } from "@/lib/api/types";

import { groupTemplates } from "./grouping";
import { TemplateDialog } from "./template-dialog";

/**
 * Settings, Templates & tags (G8): the texts a crew sends again and again, and under
 * them its tags (#298). /templates redirects here.
 */
export default function TemplatesSettingsPage() {
  const t = useT();
  const templates = useTemplates();
  const deleteTemplate = useDeleteTemplate();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState<Template | null>(null);

  const { role } = useActiveCompany();
  const company = useCompany();
  const words = useMessageWords(MERGE_FIELD_TOKENS, company.data?.name ?? "");
  // #461: curating the shared set is admin's — a template is words the whole
  // crew sends in the business's name. Using them is untouched: the composer's
  // "/" picker reads the same list and every member still has it. Without this
  // a member deep-linking here would open an editor the API answers with 403.
  const canCurate = role === "owner" || role === "admin";

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(template: Template) {
    setEditing(template);
    setDialogOpen(true);
  }

  let templateRows;
  if (templates.isPending) {
    templateRows = (
      <ListSkeleton
        rows={3}
        lines={2}
        label={t("appShell.templatesLoading")}
        className="rounded-lg border bg-card p-4"
      />
    );
  } else if (templates.isError) {
    templateRows = <LoadError onRetry={() => void templates.refetch()} />;
  } else if (templates.data.data.length === 0) {
    templateRows = (
      <div className="rounded-lg border bg-card px-4 py-10 text-center">
        <p className="text-sm text-muted-foreground">
          {t("appShell.templatesEmpty")}
        </p>
      </div>
    );
  } else {
    templateRows = (
      <div className="space-y-5">
        {groupTemplates(templates.data.data).map((group) => (
          <div key={group.label ?? "__ungrouped"} className="space-y-2">
            {/* #274: the heading appears only once a workspace has actually
                grouped something. A single "Uncategorised" band over every
                template in a five-template shop is chrome that describes
                nothing. */}
            {group.label !== null && (
              <h3 className={cn(SECTION_LABEL_CLASS, "px-1")}>
                {group.label}
              </h3>
            )}
            <div className="divide-y rounded-lg border bg-card">
              {group.rows.map((template) => (
                <ItemRow
                  key={template.id}
                  className="px-4 sm:px-5"
                  title={template.name}
                  detail={<span className="line-clamp-2">{messageInBox(template.body, words)}</span>}
                  onOpen={canCurate ? () => openEdit(template) : undefined}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <SettingsPage title={t("appShell.templatesTitle")}>
      <div id="templates-list" className="space-y-4">
        {canCurate ? (
          <div className="flex justify-end">
            <Button onClick={openCreate}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("appShell.templateNew")}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("appShell.templatesReadOnlyNote")}
          </p>
        )}

        {templateRows}
      </div>

      <TemplateDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        template={editing}
        onDelete={() => {
          setDialogOpen(false);
          setDeleting(editing);
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("appShell.templateDeleteTitle", {
          name: deleting?.name ?? "",
        })}
        description={t("appShell.templateDeleteBody")}
        cancelLabel={t("appShell.templateKeepIt")}
        confirmLabel={t("common.delete")}
        pendingLabel={t("appShell.templateDeleting")}
        pending={deleteTemplate.isPending}
        onConfirm={() => {
          if (!deleting) return;
          deleteTemplate.mutate(deleting.id, {
            onSuccess: () => {
              setDeleting(null);
              toast.success(t("appShell.templateDeleted"));
            },
            onError: (cause) =>
              toast.error(
                cause instanceof ApiError
                  ? cause.message
                  : t("appShell.templateDeleteFailed"),
              ),
          });
        }}
      />

      {/* #298: the tag list, ordered by use. The near-duplicates sit next to
          each other with wildly different counts, and the dead ones collect at
          the bottom — which is the whole of "see the sprawl". */}
      <TagManagementCard canManage={canCurate} />
    </SettingsPage>
  );
}

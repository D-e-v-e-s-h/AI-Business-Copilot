"use client";

import { useRouter } from "next/navigation";
import { Dialog } from "@copilot/ui";

import { useCreateApplication } from "../../hooks/use-application-mutations";
import { ApplicationForm, emptyFormValues, toCreateRequest } from "./application-form";

export interface CreateApplicationDialogProps {
  open: boolean;
  onClose: () => void;
}

export const CreateApplicationDialog = ({ open, onClose }: CreateApplicationDialogProps) => {
  const router = useRouter();
  const createApplication = useCreateApplication();

  if (!open) {
    return null;
  }

  return (
    <Dialog open={open} title="New application" onClose={onClose}>
      <ApplicationForm
        // Remounts on each open, so a cancelled draft is not still in the fields
        // the next time the dialog is used.
        key={open ? "open" : "closed"}
        mode="create"
        initialValues={emptyFormValues}
        submitting={createApplication.isPending}
        error={createApplication.error}
        onCancel={onClose}
        onSubmit={(values) => {
          createApplication.mutate(toCreateRequest(values), {
            onSuccess: (application) => {
              onClose();
              // Straight to the detail page: a new application is PENDING and
              // the next thing to do is generate its tools.
              router.push(`/applications/${encodeURIComponent(application.integrationId)}`);
            }
          });
        }}
      />
    </Dialog>
  );
};

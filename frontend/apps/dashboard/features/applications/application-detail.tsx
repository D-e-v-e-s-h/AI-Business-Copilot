"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Card, tokens } from "@copilot/ui";
import type { Application } from "@copilot/types";

import { toErrorMessage, useUpdateApplication } from "../../hooks/use-application-mutations";
import { useApplication } from "../../hooks/use-applications";
import { ApplicationActions } from "./application-actions";
import { ApplicationForm, toUpdateRequest, type ApplicationFormValues } from "./application-form";
import { ApplicationStatusBadge, STATUS_DESCRIPTION } from "./application-status-badge";

/** The stored application, rendered back into the form's shape for editing. */
const toFormValues = (application: Application): ApplicationFormValues => ({
  applicationName: application.applicationName,
  applicationType: application.applicationType,
  baseApiUrl: application.baseApiUrl,
  swaggerUrl: application.swaggerUrl,
  allowedOrigins: application.allowedOrigins.join("\n"),
  authenticationType: application.authenticationType,
  // Never populated: credentials are write-only and the API does not return them.
  bearerToken: "",
  apiKey: "",
  headerName: "",
  clientId: "",
  clientSecret: "",
  tokenUrl: "",
  injectSettings: application.injectSettings,
  settingsPath: application.settingsPath ?? ""
});

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: tokens.space(3), alignItems: "baseline" }}>
    <dt style={{ color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>{label}</dt>
    <dd style={{ margin: 0, fontSize: tokens.font.size.md, wordBreak: "break-word" }}>{children}</dd>
  </div>
);

export const ApplicationDetail = ({ integrationId }: { integrationId: string }) => {
  const [editing, setEditing] = useState(false);
  const { data: application, error, isPending } = useApplication(integrationId);
  const updateApplication = useUpdateApplication(integrationId);

  if (isPending) {
    return <Card description="Loading application…" />;
  }

  if (error) {
    // A 404 here is indistinguishable from another company's application by
    // design — the backend answers both the same way so nothing can be probed.
    return <Card title="Could not load application" description={toErrorMessage(error)} />;
  }

  const initialValues = toFormValues(application);

  return (
    <div style={{ display: "grid", gap: tokens.space(5), fontFamily: tokens.font.family }}>
      <div>
        <Link href="/applications" style={{ color: tokens.color.primary, fontSize: tokens.font.size.md }}>
          ← All applications
        </Link>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: tokens.space(4) }}>
        <div style={{ display: "flex", alignItems: "center", gap: tokens.space(3) }}>
          <h1 style={{ margin: 0, fontSize: tokens.font.size.xl }}>{application.applicationName}</h1>
          <ApplicationStatusBadge status={application.status} />
        </div>

        <Button
          variant="secondary"
          onClick={() => {
            setEditing((current) => !current);
          }}
        >
          {editing ? "Cancel edit" : "Edit"}
        </Button>
      </div>

      <p style={{ margin: 0, color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>
        {STATUS_DESCRIPTION[application.status]}
      </p>

      <Card title="Actions">
        <ApplicationActions application={application} />
      </Card>

      {editing ? (
        <Card title="Edit application">
          <ApplicationForm
            mode="edit"
            initialValues={initialValues}
            hasCredentials={application.hasCredentials}
            submitting={updateApplication.isPending}
            error={updateApplication.error}
            onCancel={() => {
              setEditing(false);
            }}
            onSubmit={(values) => {
              const body = toUpdateRequest(values, initialValues);

              // The backend rejects an empty body with "At least one field must
              // be provided", which is a confusing thing to show someone who
              // simply changed nothing.
              if (Object.keys(body).length === 0) {
                setEditing(false);
                return;
              }

              updateApplication.mutate(body, {
                onSuccess: () => {
                  setEditing(false);
                }
              });
            }}
          />
        </Card>
      ) : (
        <Card title="Details">
          <dl style={{ display: "grid", gap: tokens.space(3), margin: 0 }}>
            <Row label="Application ID">
              <code>{application.integrationId}</code>
            </Row>
            <Row label="Type">{application.applicationType}</Row>
            <Row label="Base API URL">{application.baseApiUrl}</Row>
            <Row label="Swagger URL">{application.swaggerUrl}</Row>
            <Row label="Authentication">
              {application.authenticationType}
              {application.hasCredentials ? " · credentials stored" : " · no credentials stored"}
            </Row>
            <Row label="Inject settings">
              {application.injectSettings ? `Yes — ${application.settingsPath ?? ""}` : "No"}
            </Row>
            <Row label="Allowed browser origins">
              {application.allowedOrigins.length === 0 ? (
                <span style={{ color: tokens.color.textMuted }}>
                  None. No website&rsquo;s embedded widget may call this application&rsquo;s chat API.
                </span>
              ) : (
                <ul style={{ margin: 0, paddingLeft: tokens.space(4) }}>
                  {application.allowedOrigins.map((origin) => (
                    <li key={origin}>
                      <code>{origin}</code>
                    </li>
                  ))}
                </ul>
              )}
            </Row>
            <Row label="Last synced">
              {application.lastSyncedAt === null ? "Never" : new Date(application.lastSyncedAt).toLocaleString()}
            </Row>
            <Row label="Created">{new Date(application.createdAt).toLocaleString()}</Row>
          </dl>
        </Card>
      )}
    </div>
  );
};

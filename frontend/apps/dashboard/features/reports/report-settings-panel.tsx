"use client";

import { useState } from "react";
import { Button, Card, tokens } from "@copilot/ui";

import { toErrorMessage } from "../../hooks/use-application-mutations";
import { useCreateReportSettings, useUpdateReportSettings } from "../../hooks/use-report-mutations";
import { useReportSettings } from "../../hooks/use-report-settings";
import { ReportApplicationSelect } from "./report-application-select";
import { ReportSettingsForm } from "./report-settings-form";
import {
  emptyReportSettingsValues,
  toCreateRequest,
  toFormValues,
  toUpdateRequest,
  type ReportSettingsFormValues
} from "./report-settings-request";

/**
 * The configuration behind the report listing above: one settings document per
 * application, so the panel begins by choosing one.
 *
 * It lives inside `/reports` rather than under a route of its own because the
 * canvas's dashboard tree names nine sections and `report-settings/` is not one
 * of them. Adding a tenth route would be an architecture change.
 */

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: tokens.space(3), alignItems: "baseline" }}>
    <dt style={{ color: tokens.color.textMuted, fontSize: tokens.font.size.md }}>{label}</dt>
    <dd style={{ margin: 0, fontSize: tokens.font.size.md, wordBreak: "break-word" }}>{children}</dd>
  </div>
);

export const ReportSettingsPanel = () => {
  const [applicationId, setApplicationId] = useState("");
  const [editing, setEditing] = useState(false);

  const { data: settings, error, isPending, isFetching } = useReportSettings(applicationId);
  const createSettings = useCreateReportSettings();
  const updateSettings = useUpdateReportSettings();

  const chooseApplication = (value: string): void => {
    setApplicationId(value);
    // A form open against one application must not stay open over another's
    // data; the initial values are seeded once, per settings document.
    setEditing(false);
    // Both mutations outlive the form they belong to, so a failure against one
    // application would otherwise render its field errors over the next one's
    // inputs — describing values that application never had.
    createSettings.reset();
    updateSettings.reset();
  };

  const body = (): React.ReactNode => {
    if (applicationId === "") {
      return <p style={{ margin: 0, color: tokens.color.textMuted }}>Choose an application to configure its report.</p>;
    }

    // `isPending` is "no data and no error yet" for this application, which
    // covers a paused query as well as a running one — falling through on a
    // paused fetch would show a create form for an application that may already
    // be configured. A refetch of data we already have keeps the current view.
    if (isPending) {
      return (
        <p style={{ margin: 0, color: tokens.color.textMuted }}>
          {isFetching ? "Loading report settings…" : "Waiting to load report settings…"}
        </p>
      );
    }

    if (error) {
      return <p style={{ margin: 0, color: tokens.color.danger }}>{toErrorMessage(error)}</p>;
    }

    // `null` is the ordinary "never configured" state, not a failure: the hook
    // translates the backend's 404 into it and lets every other status through.
    if (settings === null) {
      return (
        <ReportSettingsForm
          // Re-seeded per application. Without this the form keeps its position
          // in the tree across a switch, and with it everything typed for the
          // application before — which a submit would then save against this one.
          key={applicationId}
          mode="create"
          initialValues={emptyReportSettingsValues()}
          submitting={createSettings.isPending}
          error={createSettings.error}
          onSubmit={(values: ReportSettingsFormValues) => {
            createSettings.mutate(toCreateRequest(applicationId, values));
          }}
        />
      );
    }

    const initialValues = toFormValues(settings);

    if (editing) {
      return (
        <ReportSettingsForm
          // Re-seeded whenever the stored document changes, so a save leaves the
          // form showing what was actually stored rather than what was typed.
          // The id is part of the key too, so two applications cannot share a
          // form instance by having the same `updatedAt`.
          key={`${settings.reportSettingId}:${settings.updatedAt}`}
          mode="edit"
          initialValues={initialValues}
          submitting={updateSettings.isPending}
          error={updateSettings.error}
          onCancel={() => {
            setEditing(false);
          }}
          onSubmit={(values: ReportSettingsFormValues) => {
            const patch = toUpdateRequest(values, initialValues);

            // The backend rejects an empty body with "At least one field must be
            // provided", which is a confusing thing to show someone who simply
            // changed nothing.
            if (Object.keys(patch).length === 0) {
              setEditing(false);
              return;
            }

            updateSettings.mutate(
              { reportSettingId: settings.reportSettingId, body: patch },
              {
                onSuccess: () => {
                  setEditing(false);
                }
              }
            );
          }}
        />
      );
    }

    return (
      <dl style={{ display: "grid", gap: tokens.space(2), margin: 0 }}>
        <Row label="Scheduled">{settings.isEnabled ? "On" : "Off"}</Row>
        <Row label="Report time">
          {settings.reportTime} ({settings.timezone})
        </Row>
        <Row label="Frequency">{settings.reportFrequency}</Row>
        <Row label="Delivery">
          {settings.deliveryChannel}
          {settings.deliveryDestination === undefined ? "" : ` → ${settings.deliveryDestination}`}
        </Row>
        <Row label="Sections">
          {settings.selectedSections.length === 0 ? (
            <span style={{ color: tokens.color.textMuted }}>None selected</span>
          ) : (
            settings.selectedSections.join(", ")
          )}
        </Row>
        <Row label="Last updated">{new Date(settings.updatedAt).toLocaleString()}</Row>
      </dl>
    );
  };

  const canEdit = applicationId !== "" && settings !== null && settings !== undefined;

  return (
    <Card>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: tokens.space(3),
          marginBottom: tokens.space(4)
        }}
      >
        <h2 style={{ margin: 0, fontFamily: tokens.font.family, fontSize: tokens.font.size.lg }}>Report settings</h2>

        <div style={{ display: "flex", alignItems: "center", gap: tokens.space(3) }}>
          <ReportApplicationSelect label="Application" value={applicationId} onChange={chooseApplication} />

          {canEdit ? (
            <Button
              variant="secondary"
              onClick={() => {
                setEditing((current) => !current);
              }}
            >
              {editing ? "Cancel edit" : "Edit"}
            </Button>
          ) : null}
        </div>
      </div>

      {body()}
    </Card>
  );
};

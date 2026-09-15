"use client";

import { Button, tokens } from "@copilot/ui";
import type { Application } from "@copilot/types";

import {
  useActivateApplication,
  useDeactivateApplication,
  useGenerateTools,
  useTestConnection
} from "../../hooks/use-application-mutations";

/**
 * The three action routes plus activate/deactivate.
 *
 * Two of them report a result worth keeping on screen rather than in a toast
 * that disappears: a connection test's outcome, and how many tools a generation
 * produced. Both are rendered in place, beside the application they describe.
 */
export const ApplicationActions = ({ application }: { application: Application }) => {
  const activate = useActivateApplication();
  const deactivate = useDeactivateApplication();
  const testConnection = useTestConnection();
  const generateTools = useGenerateTools();

  const busy =
    activate.isPending || deactivate.isPending || testConnection.isPending || generateTools.isPending;

  const testResult = testConnection.data;
  const toolsResult = generateTools.data;

  return (
    <div style={{ display: "grid", gap: tokens.space(3) }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: tokens.space(2) }}>
        <Button
          disabled={busy}
          onClick={() => {
            generateTools.mutate(application.integrationId);
          }}
        >
          {generateTools.isPending ? "Generating…" : "Generate tools"}
        </Button>

        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            testConnection.mutate(application.integrationId);
          }}
        >
          {testConnection.isPending ? "Testing…" : "Test connection"}
        </Button>

        {application.status === "INACTIVE" ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              activate.mutate(application.integrationId);
            }}
          >
            Activate
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              deactivate.mutate(application.integrationId);
            }}
          >
            Deactivate
          </Button>
        )}
      </div>

      {/*
        A 200 response can still carry `success: false` — the request reached us,
        the customer's API refused. That is not an error to toast; it is the
        answer the user asked for.
      */}
      {testResult ? (
        <p
          style={{
            margin: 0,
            fontFamily: tokens.font.family,
            fontSize: tokens.font.size.md,
            color: testResult.success ? tokens.color.success : tokens.color.danger
          }}
        >
          {testResult.success ? "Connection succeeded" : "Connection failed"}
          {testResult.statusCode === undefined ? "" : ` (HTTP ${testResult.statusCode})`} — {testResult.message}
        </p>
      ) : null}

      {toolsResult ? (
        <p
          style={{
            margin: 0,
            fontFamily: tokens.font.family,
            fontSize: tokens.font.size.md,
            color: tokens.color.textMuted
          }}
        >
          {toolsResult.toolsGenerated} tool{toolsResult.toolsGenerated === 1 ? "" : "s"} generated from the Swagger
          document.
        </p>
      ) : null}
    </div>
  );
};

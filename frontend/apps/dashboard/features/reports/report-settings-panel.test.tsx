import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { createApiStub, fails, ok, paged } from "../../test/api-stub";
import { aReportSettings, anApplication } from "../../test/fixtures";
import { renderWithProviders } from "../../test/harness";
import { ReportSettingsPanel } from "./report-settings-panel";

/**
 * Report settings: one document per application, so the panel begins by
 * choosing one.
 *
 * Two behaviours carry most of the weight here. A **404 is not a failure** — it
 * is the starting state of every application, answered with a create form
 * rather than an error, while every other status still surfaces. And **switching
 * application must reset everything**, because both mutations outlive the form
 * they belong to: a validation failure against one application would otherwise
 * render its field messages over the next one's inputs, describing values that
 * application never had.
 */

const APPLICATIONS = "/api/integrations";
const SETTINGS = "/api/report-settings";
const settingsFor = (applicationId: string): string => `${SETTINGS}/${applicationId}`;

const twoApplications = () =>
  paged(
    [
      anApplication({ integrationId: "app_1", applicationName: "Shop" }),
      anApplication({ integrationId: "app_2", applicationName: "Warehouse" })
    ],
    { total: 2 }
  );

const panelStub = () => createApiStub().get(APPLICATIONS, twoApplications);

const chooseApplication = async (value = "app_1"): Promise<void> => {
  await screen.findByRole("option", { name: "Shop" });
  await userEvent.selectOptions(screen.getByLabelText("Application"), value);
};

const notConfigured = () => fails(404, "NOT_FOUND", "Report settings not found");

describe("choosing an application", () => {
  it("asks for nothing until one is chosen", async () => {
    const stub = panelStub();

    renderWithProviders(<ReportSettingsPanel />, { stub });

    expect(await screen.findByText("Choose an application to configure its report.")).toBeInTheDocument();
    expect(stub.calls.filter((call) => call.pathname.startsWith(SETTINGS))).toHaveLength(0);
  });

  it("treats a 404 as 'never configured' and offers the create form", async () => {
    const stub = panelStub().get(settingsFor("app_1"), notConfigured);

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();

    expect(await screen.findByRole("button", { name: "Save report settings" })).toBeInTheDocument();
    expect(screen.queryByText("Report settings not found")).not.toBeInTheDocument();
  });

  it("does not disguise a 403 as 'never configured'", async () => {
    const stub = panelStub().get(settingsFor("app_1"), () => fails(403, "FORBIDDEN", "Forbidden"));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();

    expect(await screen.findByText("Forbidden")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save report settings" })).not.toBeInTheDocument();
  });

  it("shows the stored document rather than a form when one exists", async () => {
    const stub = panelStub().get(settingsFor("app_1"), () => ok(aReportSettings()));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();

    expect(await screen.findByText("08:00 (Asia/Kolkata)")).toBeInTheDocument();
    expect(screen.getByText(/WHATSAPP → \+919876543210/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("creating settings", () => {
  it("sends the mappings for the selected section and nothing for the others", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () => ok(aReportSettings()));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.type(screen.getByLabelText(/WhatsApp number/), "+919876543210");
    await userEvent.click(screen.getByLabelText("Sales trend"));

    await userEvent.type(screen.getByLabelText(/Tool ID/), "tool_sales");
    await userEvent.type(screen.getByLabelText(/Label field/), "data.month");
    await userEvent.type(screen.getByLabelText(/Value field/), "data.total");

    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", SETTINGS)).toHaveLength(1);
    });
    expect(stub.callsTo("POST", SETTINGS)[0]?.body).toEqual({
      applicationId: "app_1",
      isEnabled: true,
      reportTime: "08:00",
      timezone: "UTC",
      reportFrequency: "DAILY",
      deliveryChannel: "WHATSAPP",
      deliveryDestination: "+919876543210",
      selectedSections: ["salesTrend"],
      sectionToolMapping: { salesTrend: "tool_sales" },
      sectionFieldMapping: { salesTrend: { labelField: "data.month", valueField: "data.total" } }
    });
  });

  it("offers a section's mapping inputs only once the section is selected", async () => {
    const stub = panelStub().get(settingsFor("app_1"), notConfigured);

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    // Four disabled pairs would be four ways to type something never sent.
    expect(screen.queryByLabelText(/Tool ID/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText("Sales trend"));

    expect(screen.getByLabelText(/Tool ID/)).toBeInTheDocument();
  });

  it("omits an untyped WhatsApp number entirely, so the backend says 'required' rather than complaining about ''", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () => ok(aReportSettings()));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    await waitFor(() => {
      expect(stub.callsTo("POST", SETTINGS)).toHaveLength(1);
    });
    expect(stub.callsTo("POST", SETTINGS)[0]?.body).not.toHaveProperty("deliveryDestination");
  });

  it("says what the schedule will now do, and that an unticked one does nothing", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () => ok(aReportSettings({ isEnabled: false })));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Report settings were saved. Scheduled reporting is off."
    );
  });
});

describe("mapping validation", () => {
  it("renders the use case's per-section message against that section's tool field", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", {
          "body.sectionToolMapping.salesTrend": "Sales trend needs a tool."
        })
      );

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByLabelText("Sales trend"));
    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    expect(await screen.findByText("Sales trend needs a tool.")).toBeInTheDocument();
  });

  it("renders the DTO's deeper message against the exact field path it names", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", {
          // One level deeper than the message above: the DTO reports a bad path
          // as `<section>.<key>`, and reading only the shallower key would leave
          // a malformed path rejected with nothing on screen.
          "body.sectionFieldMapping.salesTrend.labelField": "Array indices are not accepted."
        })
      );

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByLabelText("Sales trend"));
    await userEvent.type(screen.getByLabelText(/Label field/), "data.rows[0].month");
    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    expect(await screen.findByText("Array indices are not accepted.")).toBeInTheDocument();
  });

  it("does not toast a validation failure on top of the field messages", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .post(SETTINGS, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", { "body.timezone": "Unknown IANA timezone." })
      );

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));

    expect(await screen.findByText("Unknown IANA timezone.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("editing stored settings", () => {
  it("sends only the field that changed", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), () => ok(aReportSettings()))
      .patch(settingsFor("rs_1"), () => ok(aReportSettings({ reportTime: "09:30" })));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));

    await userEvent.clear(screen.getByLabelText(/Report time/));
    await userEvent.type(screen.getByLabelText(/Report time/), "09:30");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", settingsFor("rs_1"))).toHaveLength(1);
    });
    expect(stub.callsTo("PATCH", settingsFor("rs_1"))[0]?.body).toEqual({ reportTime: "09:30" });
  });

  it("sends the three mapping fields together, because the use case validates the merged document", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), () => ok(aReportSettings()))
      .patch(settingsFor("rs_1"), () => ok(aReportSettings()));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));

    // Adding one section changes the selection and both mappings at once.
    await userEvent.click(screen.getByLabelText("Top products"));

    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(stub.callsTo("PATCH", settingsFor("rs_1"))).toHaveLength(1);
    });

    const body = stub.callsTo("PATCH", settingsFor("rs_1"))[0]?.body as Record<string, unknown>;

    expect(Object.keys(body).sort()).toEqual(["sectionFieldMapping", "sectionToolMapping", "selectedSections"]);
    expect(body.selectedSections).toEqual(["salesTrend", "topProducts"]);
  });

  it("sends nothing when nothing changed, rather than a body the backend would reject", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), () => ok(aReportSettings()))
      .patch(settingsFor("rs_1"), () => ok(aReportSettings()));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    });
    expect(stub.callsTo("PATCH", settingsFor("rs_1"))).toHaveLength(0);
  });

  it("refetches the document, so the panel shows what was stored rather than what was typed", async () => {
    let stored = aReportSettings();
    const stub = panelStub()
      .get(settingsFor("app_1"), () => ok(stored))
      .patch(settingsFor("rs_1"), () => {
        stored = aReportSettings({ reportTime: "09:30", updatedAt: "2026-03-01T00:00:00.000Z" });

        return ok(stored);
      });

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));

    await userEvent.clear(screen.getByLabelText(/Report time/));
    await userEvent.type(screen.getByLabelText(/Report time/), "09:30");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("09:30 (Asia/Kolkata)")).toBeInTheDocument();
  });
});

describe("switching between applications", () => {
  it("closes an open edit form rather than pointing it at another application's data", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), () => ok(aReportSettings()))
      .get(settingsFor("app_2"), () => ok(aReportSettings({ reportSettingId: "rs_2", applicationId: "app_2" })));

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_2");

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
    });
  });

  it("clears a field error left by the previous application, which never had those values", async () => {
    const stub = panelStub()
      .get(settingsFor("app_1"), notConfigured)
      .get(settingsFor("app_2"), notConfigured)
      .post(SETTINGS, () =>
        fails(400, "VALIDATION_ERROR", "Validation failed", { "body.timezone": "Unknown IANA timezone." })
      );

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.click(screen.getByRole("button", { name: "Save report settings" }));
    expect(await screen.findByText("Unknown IANA timezone.")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_2");

    // Both mutations outlive the form, so the message has to be reset explicitly.
    await waitFor(() => {
      expect(screen.queryByText("Unknown IANA timezone.")).not.toBeInTheDocument();
    });
  });

  it("re-seeds the create form per application, so a draft cannot be saved against the wrong one", async () => {
    const stub = panelStub().get(settingsFor("app_1"), notConfigured).get(settingsFor("app_2"), notConfigured);

    renderWithProviders(<ReportSettingsPanel />, { stub });
    await chooseApplication();
    await screen.findByRole("button", { name: "Save report settings" });

    await userEvent.type(screen.getByLabelText(/Timezone/), "/Berlin");

    await userEvent.selectOptions(screen.getByLabelText("Application"), "app_2");

    await waitFor(() => {
      expect(screen.getByLabelText(/Timezone/)).toHaveValue("UTC");
    });
  });
});

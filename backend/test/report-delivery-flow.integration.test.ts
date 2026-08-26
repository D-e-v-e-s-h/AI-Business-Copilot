import assert from "node:assert/strict";
import test from "node:test";

import { WhatsAppCloudReportSender } from "../src/infrastructure/whatsapp/whatsapp-cloud-report-sender.js";
import type { WhatsAppConfigResolution } from "../src/config/whatsapp.js";
import { FirestoreNotificationRepository } from "../src/infrastructure/firestore/repository/notification.repository.js";
import { FirestoreNotificationRecipientRepository } from "../src/infrastructure/firestore/repository/notification-recipient.repository.js";
import { REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION } from "../src/modules/notifications/domain/constants/system-notification-audience.js";
import { CreateNotificationUseCase } from "../src/modules/notifications/usecase/create-notification.usecase.js";
import { ListNotificationsUseCase } from "../src/modules/notifications/usecase/list-notifications.usecase.js";
import { NotifySystemRecipientsUseCase } from "../src/modules/notifications/usecase/notify-system-recipients.usecase.js";
import { ResolveNotificationRecipientsUseCase } from "../src/modules/notification-recipients/usecase/resolve-notification-recipients.usecase.js";
import { buildReportStack } from "./helpers/report-stack.js";
import { FakeFirestore } from "./helpers/firestore.js";
import { CustomerApi, type ReceivedRequest } from "./helpers/http.js";
import { silenceConsoleWarn } from "./helpers/console.js";

/**
 * Milestone 26 end to end: the real Milestone 15 generation stack (real tool
 * execution against a real local customer API, real normalization, real
 * Chart.js and PDFKit) driving the real WhatsApp adapter against a real local
 * provider, and — on failure — the real Milestone 25 recipient resolution
 * writing real notification documents that the real Milestone 21 read API
 * returns.
 *
 * The only stand-ins are the ones the rest of the suite already accepts: OpenAI
 * (the narrator), and Firestore/Redis (in-memory fakes behind the repositories'
 * own interfaces). No WhatsApp credentials and no outbound network: the
 * "provider" is 127.0.0.1 and the token is a literal.
 */

const PHONE_NUMBER_ID = "1234567890";
const DESTINATION = "+919876543210";

const providerAt = (baseUrl: string): WhatsAppConfigResolution => ({
  configured: true,
  config: {
    apiBaseUrl: baseUrl,
    accessToken: "test-access-token",
    phoneNumberId: PHONE_NUMBER_ID,
    templateName: "daily_business_report",
    templateLanguage: "en"
  }
});

type ProviderScript = (path: "media" | "messages") => { status: number; body?: unknown };

const startProvider = async (script: ProviderScript = () => ({ status: 200, body: { id: "media-1" } })) => {
  const api = new CustomerApi((received: ReceivedRequest) => {
    const result = script(received.url.endsWith("/media") ? "media" : "messages");

    return { status: result.status, body: result.body ?? { id: "media-1" } };
  });

  await api.start();

  return api;
};

/** The real M25 fan-out over in-memory Firestore, as modules/notifications wires it. */
const buildNotifications = (firestore: FakeFirestore, permissionsByRole: Record<string, string[]>) => {
  const notificationRepository = new FirestoreNotificationRepository(firestore);
  const recipientRepository = new FirestoreNotificationRecipientRepository(firestore);
  const notifier = new CreateNotificationUseCase(notificationRepository);

  const resolver = new ResolveNotificationRecipientsUseCase(recipientRepository, {
    execute: async (input: { role: string; permission: string }) =>
      (permissionsByRole[input.role] ?? []).includes(input.permission)
  });

  return {
    recipientRepository,
    systemNotifier: new NotifySystemRecipientsUseCase(resolver, notifier),
    list: new ListNotificationsUseCase(notificationRepository)
  };
};

/** GET /api/notifications for one user, as the Milestone 21 read API serves it. */
const listFor = (
  notifications: ReturnType<typeof buildNotifications>,
  companyId: string,
  userId: string
) => notifications.list.execute({ owner: { companyId, userId }, page: 1, limit: 50 });

const observedUser = (companyId: string, userId: string, role: string) => ({
  recipientId: `recipient-${userId}`,
  companyId,
  userId,
  role,
  lastSeenAt: "2026-08-26T00:00:00.000Z",
  createdAt: "2026-08-26T00:00:00.000Z",
  updatedAt: "2026-08-26T00:00:00.000Z"
});

// --------------------------------------------------------------------------
// The happy path, all the way through
// --------------------------------------------------------------------------

test("a scheduled report is generated, rendered and delivered to the configured number", async () => {
  const provider = await startProvider();
  const stack = await buildReportStack({
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-26"
    });

    assert.equal(result.status, "GENERATED");
    assert(result.status === "GENERATED");
    assert.deepEqual(result.delivery, { status: "DELIVERED", attempts: 1 });

    // A genuinely rendered PDF reached the provider, not a placeholder.
    assert.equal(result.pdf.subarray(0, 4).toString("utf8"), "%PDF");

    const upload = provider.received.find((received) => received.url.endsWith("/media"))!;
    assert.ok(upload.body.includes("%PDF"), "the uploaded part must carry a real PDF");

    const message = JSON.parse(provider.received.find((received) => received.url.endsWith("/messages"))!.body);
    assert.equal(message.to, DESTINATION);
    assert.equal(message.template.components[0].parameters[0].document.id, "media-1");

    // The analytics snapshot still happened, in the same run.
    const analytics = await stack.analytics.listForApplication.execute({ companyId: "company-1", applicationId: "app-1", limit: 20 });
    assert.equal(analytics.length, 1);
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

test("the customer's business data never leaves in the message payload", async () => {
  const provider = await startProvider();
  const stack = await buildReportStack({
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });

    const message = provider.received.find((received) => received.url.endsWith("/messages"))!.body;

    // Every one of these is a real value in the seeded customer API responses.
    for (const value of ["Sprocket", "Electronics", "BOLT-1", "5000", "January"]) {
      assert.equal(message.includes(value), false, `"${value}" must stay inside the PDF`);
    }
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

// --------------------------------------------------------------------------
// Failure isolation, against the real stack
// --------------------------------------------------------------------------

test("a provider outage costs the delivery but not the report", async () => {
  const provider = await startProvider((path) => (path === "media" ? { status: 200, body: { id: "media-1" } } : { status: 503 }));
  const delays: number[] = [];
  const stack = await buildReportStack({
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async (ms) => void delays.push(ms))
  });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-26"
    });

    assert.equal(result.status, "GENERATED");
    assert(result.status === "GENERATED");
    assert.equal(result.delivery.status, "FAILED");
    assert.deepEqual(delays, [1_000, 2_000], "one attempt plus two backed-off retries");

    // The report was still produced and persisted.
    assert.equal(result.pdf.subarray(0, 4).toString("utf8"), "%PDF");
    const analytics = await stack.analytics.listForApplication.execute({ companyId: "company-1", applicationId: "app-1", limit: 20 });
    assert.equal(analytics.length, 1);
    assert.equal(analytics[0]!.date, "2026-08-26");
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

test("a re-run after a failed delivery updates the same analytics document rather than duplicating it", async () => {
  // BullMQ retries the whole job; M15's snapshot is idempotent per application
  // and date, and delivery adds nothing that breaks that.
  const provider = await startProvider((path) => (path === "media" ? { status: 200, body: { id: "media-1" } } : { status: 500 }));
  const stack = await buildReportStack({
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });

    const analytics = await stack.analytics.listForApplication.execute({ companyId: "company-1", applicationId: "app-1", limit: 20 });

    assert.equal(analytics.length, 1);
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

// --------------------------------------------------------------------------
// The "Report Delivery Failed" notification, through real recipient resolution
// --------------------------------------------------------------------------

test("a failed delivery reaches the users the M25 directory resolves for report-settings:view", async () => {
  const provider = await startProvider((path) => (path === "media" ? { status: 200, body: { id: "media-1" } } : { status: 401 }));
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, {
    Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION],
    Employee: []
  });

  await notifications.recipientRepository.save(observedUser("company-1", "user-admin", "Admin"));
  await notifications.recipientRepository.save(observedUser("company-1", "user-employee", "Employee"));
  await notifications.recipientRepository.save(observedUser("company-2", "user-other", "Admin"));

  const stack = await buildReportStack({
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });

    const admin = await listFor(notifications, "company-1", "user-admin");
    const employee = await listFor(notifications, "company-1", "user-employee");
    const otherTenant = await listFor(notifications, "company-2", "user-other");

    // The Admin gets both the "generated" notice and the delivery failure.
    assert.equal(admin.items.length, 2);
    const failure = admin.items.find((item) => item.type === "FAILURE")!;
    assert.match(failure.message, /could not be delivered/);
    assert.equal(failure.isRead, false);

    // An Employee holds no report permission, so hears about neither.
    assert.equal(employee.items.length, 0);
    // And another tenant's Admin is never in this company's audience.
    assert.equal(otherTenant.items.length, 0);
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

test("the stored delivery-failure notification carries no phone number and no credential", async () => {
  const provider = await startProvider((path) => (path === "media" ? { status: 200, body: { id: "media-1" } } : { status: 403 }));
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, { Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION] });

  await notifications.recipientRepository.save(observedUser("company-1", "user-admin", "Admin"));

  const stack = await buildReportStack({
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });

    const stored = await listFor(notifications, "company-1", "user-admin");
    const failure = stored.items.find((item) => item.type === "FAILURE")!;

    assert.equal(failure.message.includes(DESTINATION), false);
    assert.equal(failure.message.includes("test-access-token"), false);
    // A status code is the useful, safe half of what happened.
    assert.match(failure.message, /HTTP 403/);
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

test("a successful delivery produces only the report-generated notification", async () => {
  const provider = await startProvider();
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, { Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION] });

  await notifications.recipientRepository.save(observedUser("company-1", "user-admin", "Admin"));

  const stack = await buildReportStack({
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-26" });

    const stored = await listFor(notifications, "company-1", "user-admin");

    assert.equal(stored.items.length, 1);
    assert.equal(stored.items[0]!.type, "SUCCESS");
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

// --------------------------------------------------------------------------
// An unconfigured deployment
// --------------------------------------------------------------------------

test("an unconfigured deployment still generates reports and notifies nobody about delivery", async () => {
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, { Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION] });

  await notifications.recipientRepository.save(observedUser("company-1", "user-admin", "Admin"));

  const stack = await buildReportStack({
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender({ configured: false, missing: [] })
  });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-26"
    });

    assert.equal(result.status, "GENERATED");
    assert(result.status === "GENERATED");
    assert.equal(result.delivery.status, "SKIPPED");

    const stored = await listFor(notifications, "company-1", "user-admin");

    assert.equal(stored.items.length, 1, "only the report-generated notice");
    assert.equal(stored.items[0]!.type, "SUCCESS");
  } finally {
    await stack.customerApi.stop();
  }
});

// --------------------------------------------------------------------------
// A settings document from before the field existed
// --------------------------------------------------------------------------

test("a settings document with no deliveryDestination fails delivery and tells the company", async () => {
  const provider = await startProvider();
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, { Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION] });

  await notifications.recipientRepository.save(observedUser("company-1", "user-admin", "Admin"));

  const stack = await buildReportStack({
    settings: { deliveryDestination: undefined },
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-26"
    });

    assert(result.status === "GENERATED");
    assert.equal(result.delivery.status, "FAILED");
    assert.equal(provider.received.length, 0, "nothing may be sent when there is nowhere to send it");

    const stored = await listFor(notifications, "company-1", "user-admin");
    const failure = stored.items.find((item) => item.type === "FAILURE")!;

    assert.match(failure.message, /deliveryDestination is required/);
  } finally {
    await provider.stop();
    await stack.customerApi.stop();
  }
});

test("a company with nobody in the directory still generates its report", async () => {
  // M25's documented consequence: an unheard event, warned about and never
  // invented into a recipient.
  const restore = silenceConsoleWarn();
  const provider = await startProvider((path) => (path === "media" ? { status: 200, body: { id: "media-1" } } : { status: 500 }));
  const firestore = new FakeFirestore();
  const notifications = buildNotifications(firestore, { Admin: [REPORT_DELIVERY_FAILURE_NOTIFICATION_PERMISSION] });

  const stack = await buildReportStack({
    systemNotifier: notifications.systemNotifier,
    reportDelivery: new WhatsAppCloudReportSender(providerAt(provider.baseUrl), async () => {})
  });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-26"
    });

    assert.equal(result.status, "GENERATED");
  } finally {
    restore();
    await provider.stop();
    await stack.customerApi.stop();
  }
});

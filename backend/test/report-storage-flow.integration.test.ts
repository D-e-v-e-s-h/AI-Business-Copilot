import assert from "node:assert/strict";
import test from "node:test";

import type { ActivityLogger } from "../src/modules/activity-logs/domain/ports/activity-logger.js";
import type { SystemNotificationRecord } from "../src/modules/notifications/domain/ports/system-notifier.js";
import type {
  ReportDeliveryRequest,
  ReportDeliveryResult
} from "../src/modules/reports/domain/ports/report-delivery.js";
import { reportSettings } from "./helpers/fixtures.js";
import { buildReportStack } from "./helpers/report-stack.js";

/**
 * Milestone 27 end to end: the real Milestone 15 generation stack — real tool
 * execution against a real local customer API, real normalization, real
 * Chart.js and PDFKit — driving the real `Store Report` step, the real
 * `FirestoreReportRepository`, and the real list and download use cases reading
 * back what the pipeline wrote.
 *
 * The only stand-ins are the ones the rest of the suite already accepts: OpenAI
 * (the narrator), Firestore (the in-memory fake behind the repository's own
 * interface) and Cloud Storage (`InMemoryReportStorage`). Everything else is
 * the shipped code.
 *
 * What it is really here to prove is the ordering the milestone turns on:
 * storage happens after the PDF and before WhatsApp, and a storage failure
 * stops the pipeline dead rather than delivering a report nobody can re-read.
 */

const recordingDelivery = () => {
  const sent: ReportDeliveryRequest[] = [];

  return {
    sent,
    delivery: {
      deliver: async (request: ReportDeliveryRequest): Promise<ReportDeliveryResult> => {
        sent.push(request);

        return { status: "DELIVERED", attempts: 1 };
      }
    }
  };
};

const recordingLogger = () => {
  const entries: Array<{ resource: string; resourceId: string; metadata: Record<string, unknown> }> = [];

  const logger: ActivityLogger = {
    record: async (entry) => {
      entries.push({ resource: entry.resource, resourceId: entry.resourceId, metadata: entry.metadata ?? {} });
    }
  };

  return { entries, logger };
};

const recordingNotifier = () => {
  const sent: SystemNotificationRecord[] = [];

  return { sent, notifier: { notifySystem: async (record: SystemNotificationRecord) => void sent.push(record) } };
};

test("a generated report is stored, delivered, and then readable through the Reports APIs", async () => {
  const { sent, delivery } = recordingDelivery();
  const stack = await buildReportStack({ reportDelivery: delivery });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-27"
    });

    assert.equal(result.status, "GENERATED");
    assert(result.status === "GENERATED");

    // The frozen identity rules, produced by the real pipeline.
    assert.equal(result.report.reportId, "report:rs-1:2026-08-27");
    assert.equal(result.report.storagePath, "reports/company-1/rs-1/2026-08-27.pdf");
    assert.equal(result.report.fileName, "business-report-2026-08-27.pdf");
    assert.equal(result.report.contentType, "application/pdf");
    assert.equal(result.report.fileSize, result.pdf.byteLength);

    // The bytes are in Cloud Storage and are the real rendered PDF.
    const object = stack.reportStore.storage.objects.get(result.report.storagePath);
    assert.deepEqual(object?.body, result.pdf);
    assert.equal(object?.body.subarray(0, 4).toString(), "%PDF");

    // Firestore holds metadata only.
    const [document] = stack.firestore.documents("reports");
    assert.equal(document?.reportId, "report:rs-1:2026-08-27");
    assert.equal(document?.storagePath, "reports/company-1/rs-1/2026-08-27.pdf");
    assert.ok(document?.expiresAt instanceof Date, "expiresAt must be a Date so the TTL policy can act on it");
    assert.equal(JSON.stringify(document).includes("%PDF"), false, "PDF bytes must never reach Firestore");

    // Delivery still happened, with the same bytes.
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]?.pdf, result.pdf);

    // And the read APIs return it.
    const listed = await stack.reports.list.execute({ companyId: "company-1", page: 1, limit: 20 });
    assert.equal(listed.total, 1);
    assert.equal(listed.items[0]?.reportId, "report:rs-1:2026-08-27");

    const downloaded = await stack.reports.download.execute("company-1", "report:rs-1:2026-08-27");
    assert.deepEqual(downloaded.pdf, result.pdf);
  } finally {
    await stack.customerApi.stop();
  }
});

test("storage happens after the PDF is rendered and before WhatsApp is called", async () => {
  const order: string[] = [];
  const stack = await buildReportStack({
    reportDelivery: {
      deliver: async (): Promise<ReportDeliveryResult> => {
        order.push("whatsapp");

        return { status: "DELIVERED", attempts: 1 };
      }
    }
  });

  const realUpload = stack.reportStore.storage.upload.bind(stack.reportStore.storage);
  stack.reportStore.storage.upload = async (object) => {
    order.push("store");

    return realUpload(object);
  };

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-27" });

    assert.deepEqual(order, ["store", "whatsapp"]);
  } finally {
    await stack.customerApi.stop();
  }
});

test("a storage failure fails the whole job and never reaches WhatsApp", async () => {
  // "Store Report is a required step. If report storage fails, the
  // report-generation job fails and BullMQ retries the job. WhatsApp delivery
  // does not begin until the report is successfully stored."
  const { sent, delivery } = recordingDelivery();
  const { entries, logger } = recordingLogger();
  const { sent: notices, notifier } = recordingNotifier();

  const stack = await buildReportStack({
    reportDelivery: delivery,
    activityLogger: logger,
    systemNotifier: notifier
  });

  stack.reportStore.storage.failUpload = new Error("bucket unavailable");

  try {
    await assert.rejects(
      () => stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-27" }),
      /bucket unavailable/,
      "the failure must escape generation so the worker's bounded retry applies"
    );

    assert.deepEqual(sent, [], "no report may be delivered that cannot be re-read");
    // Everything downstream of Store Report is skipped too, which is the whole
    // point of the step being a gate rather than a best effort.
    assert.equal(stack.firestore.count("reports"), 0);
    assert.equal(stack.firestore.count("analytics"), 0);
    assert.deepEqual(entries, []);
    assert.deepEqual(notices, [], "and no Report Storage Failed notification is invented");
  } finally {
    await stack.customerApi.stop();
  }
});

test("a retry after a storage failure succeeds and converges on one report", async () => {
  const { sent, delivery } = recordingDelivery();
  const stack = await buildReportStack({ reportDelivery: delivery });

  stack.reportStore.storage.failNextUpload = new Error("transient bucket error");

  try {
    await assert.rejects(
      () => stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-27" }),
      /transient bucket error/
    );

    // Exactly what BullMQ does on attempt 2: the same payload, again.
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-27"
    });

    assert.equal(result.status, "GENERATED");
    assert.equal(stack.firestore.count("reports"), 1, "one document, not one per attempt");
    assert.equal(stack.reportStore.storage.objects.size, 1, "one object, not one per attempt");
    assert.equal(sent.length, 1, "and the report is delivered exactly once");
  } finally {
    await stack.customerApi.stop();
  }
});

test("re-running an already-stored report preserves createdAt and its retention window", async () => {
  const stack = await buildReportStack({});

  try {
    const first = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-27"
    });
    const second = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-27"
    });

    assert(first.status === "GENERATED" && second.status === "GENERATED");
    assert.equal(second.report.createdAt, first.report.createdAt);
    assert.equal(second.report.expiresAt.getTime(), first.report.expiresAt.getTime());
    assert.equal(stack.firestore.count("reports"), 1);
  } finally {
    await stack.customerApi.stop();
  }
});

test("the Report Generated activity log points at the report, and keeps the analytics id", async () => {
  const { entries, logger } = recordingLogger();
  const stack = await buildReportStack({ activityLogger: logger });

  try {
    const result = await stack.generateReport.execute({
      companyId: "company-1",
      applicationId: "app-1",
      date: "2026-08-27"
    });

    assert(result.status === "GENERATED");
    assert.equal(entries.length, 1);
    assert.equal(entries[0]?.resource, "REPORT");
    assert.equal(entries[0]?.resourceId, result.report.reportId);
    assert.equal(entries[0]?.metadata.analyticsId, result.analytics.analyticsId);
  } finally {
    await stack.customerApi.stop();
  }
});

test("one tenant can never list or download another tenant's report", async () => {
  const stack = await buildReportStack({
    extraSettings: [reportSettings({ reportSettingId: "rs-2", companyId: "company-2", applicationId: "app-2" })]
  });

  try {
    await stack.generateReport.execute({ companyId: "company-1", applicationId: "app-1", date: "2026-08-27" });
    await stack.generateReport.execute({ companyId: "company-2", applicationId: "app-2", date: "2026-08-27" });

    assert.equal(stack.firestore.count("reports"), 2);

    const mine = await stack.reports.list.execute({ companyId: "company-1", page: 1, limit: 20 });
    assert.equal(mine.total, 1);
    assert.equal(mine.items[0]?.companyId, "company-1");

    // The other tenant's id is known, and still unreachable — as a 404, never a
    // 403, so the id's existence is not confirmed either.
    await assert.rejects(
      () => stack.reports.download.execute("company-1", "report:rs-2:2026-08-27"),
      /was not found/
    );
    assert.deepEqual(
      (await stack.reports.download.execute("company-2", "report:rs-2:2026-08-27")).report.companyId,
      "company-2"
    );
  } finally {
    await stack.customerApi.stop();
  }
});

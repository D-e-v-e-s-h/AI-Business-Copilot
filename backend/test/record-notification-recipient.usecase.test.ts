import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreNotificationRecipientRepository } from "../src/infrastructure/firestore/repository/notification-recipient.repository.js";
import { computeRecipientId } from "../src/modules/notification-recipients/domain/entities/notification-recipient.entity.js";
import type { RecipientObservationThrottle } from "../src/modules/notification-recipients/domain/ports/recipient-observation-throttle.js";
import type { NotificationRecipientRepository } from "../src/modules/notification-recipients/domain/repository/notification-recipient.repository.js";
import { RecordNotificationRecipientUseCase } from "../src/modules/notification-recipients/usecase/record-notification-recipient.usecase.js";
import { silenceConsoleError } from "./helpers/console.js";
import { FakeFirestore } from "./helpers/firestore.js";

/**
 * Milestone 25 — observation and refresh, and the guarantee that neither can
 * ever reach the request that triggered it (approved decisions 3, 4, 5).
 */

const alwaysRecord: RecipientObservationThrottle = { shouldRecord: async () => true };
const neverRecord: RecipientObservationThrottle = { shouldRecord: async () => false };

const build = (throttle: RecipientObservationThrottle = alwaysRecord) => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreNotificationRecipientRepository(firestore);

  return { firestore, repository, useCase: new RecordNotificationRecipientUseCase(repository, throttle) };
};

const identity = { companyId: "cmp_001", userId: "usr_001", role: "Admin" };

test("a first observation records the user with the deterministic id", async () => {
  const { firestore, repository, useCase } = build();

  await useCase.observe(identity);

  assert.equal(firestore.count("notification_recipients"), 1);

  const stored = await repository.findByUser("cmp_001", "usr_001");
  assert.equal(stored?.recipientId, computeRecipientId("cmp_001", "usr_001"));
  assert.equal(stored?.role, "Admin");
  assert.equal(stored?.createdAt, stored?.lastSeenAt);
});

test("a refresh moves lastSeenAt and updatedAt but preserves createdAt", async () => {
  const { repository, useCase } = build();

  await useCase.observe(identity);
  const first = await repository.findByUser("cmp_001", "usr_001");

  // The clock has to move for the assertion to mean anything.
  await new Promise((resolve) => setTimeout(resolve, 2));
  await useCase.observe(identity);
  const second = await repository.findByUser("cmp_001", "usr_001");

  assert.equal(second?.createdAt, first?.createdAt, "createdAt records the first sighting and must survive refreshes");
  assert.ok(second!.lastSeenAt > first!.lastSeenAt);
  assert.ok(second!.updatedAt > first!.updatedAt);
});

test("a refresh never creates a second document for the same user", async () => {
  const { firestore, useCase } = build();

  await useCase.observe(identity);
  await useCase.observe(identity);
  await useCase.observe(identity);

  assert.equal(firestore.count("notification_recipients"), 1);
});

test("the token's role always wins, so a promotion is reflected immediately", async () => {
  const { repository, useCase } = build();

  await useCase.observe({ ...identity, role: "Employee" });
  await useCase.observe({ ...identity, role: "Admin" });

  assert.equal((await repository.findByUser("cmp_001", "usr_001"))?.role, "Admin");
});

test("no email or other PII is persisted, even though the JWT carries it", async () => {
  const { firestore, useCase } = build();

  // The observer's input type has no email field at all — this asserts the
  // consequence the Excalidraw states: "No email, phone number, credentials, or
  // other PII is stored."
  await useCase.observe(identity);

  const document = firestore.documents("notification_recipients")[0];
  assert.deepEqual(Object.keys(document).sort(), [
    "companyId",
    "createdAt",
    "lastSeenAt",
    "recipientId",
    "role",
    "updatedAt",
    "userId"
  ]);
});

test("a throttled observation writes nothing at all", async () => {
  const { firestore, useCase } = build(neverRecord);

  await useCase.observe(identity);

  assert.equal(firestore.count("notification_recipients"), 0);
});

test("the throttle is consulted before Firestore is touched", async () => {
  const reads: string[] = [];
  const repository: NotificationRecipientRepository = {
    save: async () => assert.fail("a throttled observation must not write"),
    findByUser: async (companyId: string) => {
      reads.push(companyId);
      return null;
    },
    listByCompany: async () => []
  };

  await new RecordNotificationRecipientUseCase(repository, neverRecord).observe(identity);

  assert.deepEqual(reads, [], "a throttled observation must not read either — the point is to stay off the hot path");
});

test("observe never rejects when the repository fails", async () => {
  const logged: unknown[] = [];
  const restore = silenceConsoleError((...args) => logged.push(args));

  try {
    const repository: NotificationRecipientRepository = {
      save: async () => {
        throw new Error("firestore unavailable");
      },
      findByUser: async () => null,
      listByCompany: async () => []
    };

    await new RecordNotificationRecipientUseCase(repository, alwaysRecord).observe(identity);
  } finally {
    restore();
  }

  assert.equal(logged.length, 1);
  const message = JSON.stringify(logged[0]);
  assert.match(message, /usr_001/);
  assert.match(message, /firestore unavailable/);
});

test("observe never rejects when the throttle itself throws", async () => {
  const restore = silenceConsoleError();

  try {
    const throwing: RecipientObservationThrottle = {
      shouldRecord: async () => {
        throw new Error("redis unavailable");
      }
    };
    const { firestore, useCase } = build(throwing);

    await useCase.observe(identity);

    assert.equal(firestore.count("notification_recipients"), 0);
  } finally {
    restore();
  }
});

test("two companies observing the same userId keep separate directory entries", async () => {
  const { firestore, repository, useCase } = build();

  await useCase.observe({ companyId: "cmp_001", userId: "usr_001", role: "Admin" });
  await useCase.observe({ companyId: "cmp_002", userId: "usr_001", role: "Intern" });

  assert.equal(firestore.count("notification_recipients"), 2);
  assert.equal((await repository.findByUser("cmp_001", "usr_001"))?.role, "Admin");
  assert.equal((await repository.findByUser("cmp_002", "usr_001"))?.role, "Intern");
});

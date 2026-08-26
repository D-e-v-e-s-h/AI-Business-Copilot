import assert from "node:assert/strict";
import test from "node:test";

import { FirestoreNotificationRecipientRepository } from "../src/infrastructure/firestore/repository/notification-recipient.repository.js";
import {
  computeRecipientId,
  type NotificationRecipient
} from "../src/modules/notification-recipients/domain/entities/notification-recipient.entity.js";
import { FakeFirestore } from "./helpers/firestore.js";

/**
 * Milestone 25 — tenant isolation of the recipient directory.
 *
 * The directory is the one collection whose contents decide *who gets told*
 * about a company's events, so a leak here is not a read of someone else's data
 * — it is a notification delivered to the wrong company. Every method is
 * therefore driven across a tenant boundary in both directions.
 */

const aRecipient = (overrides: Partial<NotificationRecipient> = {}): NotificationRecipient => {
  const companyId = overrides.companyId ?? "cmp_001";
  const userId = overrides.userId ?? "usr_001";

  return {
    recipientId: computeRecipientId(companyId, userId),
    companyId,
    userId,
    role: "Admin",
    lastSeenAt: "2026-08-26T10:30:00.000Z",
    createdAt: "2026-08-20T08:15:00.000Z",
    updatedAt: "2026-08-26T10:30:00.000Z",
    ...overrides
  };
};

const repositoryWith = (...recipients: NotificationRecipient[]) => {
  const firestore = new FakeFirestore();
  const repository = new FirestoreNotificationRecipientRepository(firestore);

  return { firestore, repository, seed: async () => Promise.all(recipients.map(async (r) => repository.save(r))) };
};

test("a saved recipient is found by its company and user", async () => {
  const { repository, seed } = repositoryWith(aRecipient());
  await seed();

  const found = await repository.findByUser("cmp_001", "usr_001");

  assert.equal(found?.userId, "usr_001");
  assert.equal(found?.role, "Admin");
});

test("another company's recipient reads as absent", async () => {
  const { repository, seed } = repositoryWith(aRecipient({ companyId: "cmp_001", userId: "usr_001" }));
  await seed();

  assert.equal(await repository.findByUser("cmp_002", "usr_001"), null);
});

test("a user this company has never observed reads as absent", async () => {
  const { repository, seed } = repositoryWith(aRecipient());
  await seed();

  assert.equal(await repository.findByUser("cmp_001", "usr_999"), null);
});

test("listByCompany returns only that company's recipients", async () => {
  const { repository, seed } = repositoryWith(
    aRecipient({ companyId: "cmp_001", userId: "usr_001" }),
    aRecipient({ companyId: "cmp_001", userId: "usr_002" }),
    aRecipient({ companyId: "cmp_002", userId: "usr_003" })
  );
  await seed();

  const ours = await repository.listByCompany("cmp_001");
  const theirs = await repository.listByCompany("cmp_002");

  assert.deepEqual(
    ours.map((recipient) => recipient.userId).sort(),
    ["usr_001", "usr_002"]
  );
  assert.deepEqual(
    theirs.map((recipient) => recipient.userId),
    ["usr_003"]
  );
});

test("a company with no observed users lists nothing rather than failing", async () => {
  const { repository } = repositoryWith();

  assert.deepEqual(await repository.listByCompany("cmp_never_seen"), []);
});

test("re-saving the same user overwrites rather than duplicating", async () => {
  const { firestore, repository, seed } = repositoryWith(aRecipient({ role: "Manager" }));
  await seed();

  await repository.save(aRecipient({ role: "Admin", lastSeenAt: "2026-08-27T00:00:00.000Z" }));

  assert.equal(firestore.count("notification_recipients"), 1);
  const found = await repository.findByUser("cmp_001", "usr_001");
  assert.equal(found?.role, "Admin");
  assert.equal(found?.lastSeenAt, "2026-08-27T00:00:00.000Z");
});

test("the stored document carries exactly the frozen field set — and no email", async () => {
  const { firestore, repository, seed } = repositoryWith(aRecipient());
  await seed();

  assert.deepEqual(Object.keys(firestore.documents("notification_recipients")[0]).sort(), [
    "companyId",
    "createdAt",
    "lastSeenAt",
    "recipientId",
    "role",
    "updatedAt",
    "userId"
  ]);
});

test("a document whose stored companyId disagrees with its id reads as absent", async () => {
  // Defence in depth: tenant isolation must not rest on the id derivation being
  // injective, so the stored companyId is re-checked after the lookup.
  const firestore = new FakeFirestore();
  const repository = new FirestoreNotificationRecipientRepository(firestore);

  firestore.seed("notification_recipients", computeRecipientId("cmp_001", "usr_001"), {
    ...aRecipient(),
    companyId: "cmp_002"
  });

  assert.equal(await repository.findByUser("cmp_001", "usr_001"), null);
});

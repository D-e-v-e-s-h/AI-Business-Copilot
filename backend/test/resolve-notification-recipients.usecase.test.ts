import assert from "node:assert/strict";
import test from "node:test";

import {
  computeRecipientId,
  type NotificationRecipient
} from "../src/modules/notification-recipients/domain/entities/notification-recipient.entity.js";
import type { PermissionLookup } from "../src/modules/notification-recipients/domain/ports/permission-lookup.js";
import type { NotificationRecipientRepository } from "../src/modules/notification-recipients/domain/repository/notification-recipient.repository.js";
import { ResolveNotificationRecipientsUseCase } from "../src/modules/notification-recipients/usecase/resolve-notification-recipients.usecase.js";
import { silenceConsoleError } from "./helpers/console.js";

/**
 * Milestone 25 — "filter by companyId → filter by required permission"
 * (Architecture_Design.excalidraw, Notification Recipient Rule).
 *
 * The permission filter is checked against a stand-in that answers from the
 * frozen default matrix's actual shape, because the point of the design is that
 * the audience follows the *existing* RBAC model rather than a second
 * vocabulary. The real `CheckPermissionUseCase` is driven end to end in
 * `recipient-resolution-flow.integration.test.ts`.
 */

const recipient = (userId: string, role: string, companyId = "cmp_001"): NotificationRecipient => ({
  recipientId: computeRecipientId(companyId, userId),
  companyId,
  userId,
  role,
  lastSeenAt: "2026-08-26T10:30:00.000Z",
  createdAt: "2026-08-20T08:15:00.000Z",
  updatedAt: "2026-08-26T10:30:00.000Z"
});

type Directory = NotificationRecipientRepository & { listedCompanies: string[] };

const directoryOf = (...recipients: NotificationRecipient[]): Directory => {
  const listedCompanies: string[] = [];

  return {
    listedCompanies,
    save: async () => undefined,
    findByUser: async () => null,
    listByCompany: async (companyId: string) => {
      listedCompanies.push(companyId);
      return recipients.filter((entry) => entry.companyId === companyId);
    }
  };
};

type Lookup = PermissionLookup & { calls: Array<{ role: string; permission: string }> };

/** Grants `permission` to exactly the named roles, and records what it was asked. */
const lookupGranting = (permission: string, ...roles: string[]): Lookup => {
  const calls: Array<{ role: string; permission: string }> = [];

  return {
    calls,
    execute: async (input) => {
      calls.push({ role: input.role, permission: input.permission });
      return input.permission === permission && roles.includes(input.role);
    }
  };
};

test("only users whose role holds the permission are resolved", async () => {
  const directory = directoryOf(
    recipient("usr_admin", "Admin"),
    recipient("usr_manager", "Manager"),
    recipient("usr_intern", "Intern")
  );
  const lookup = lookupGranting("integration:view", "Admin", "Manager");

  const resolved = await new ResolveNotificationRecipientsUseCase(directory, lookup).execute(
    "cmp_001",
    "integration:view"
  );

  assert.deepEqual(resolved, ["usr_admin", "usr_manager"]);
});

test("a company whose users hold none of the permission resolves to nobody", async () => {
  const directory = directoryOf(recipient("usr_intern", "Intern"), recipient("usr_employee", "Employee"));

  const resolved = await new ResolveNotificationRecipientsUseCase(
    directory,
    lookupGranting("analytics:view", "Admin")
  ).execute("cmp_001", "analytics:view");

  assert.deepEqual(resolved, []);
});

test("a company that has never been observed resolves to an empty list, not an error", async () => {
  const resolved = await new ResolveNotificationRecipientsUseCase(
    directoryOf(),
    lookupGranting("analytics:view", "Admin")
  ).execute("cmp_never_seen", "analytics:view");

  assert.deepEqual(resolved, []);
});

test("resolution never crosses a tenant boundary", async () => {
  const directory = directoryOf(recipient("usr_ours", "Admin", "cmp_001"), recipient("usr_theirs", "Admin", "cmp_002"));

  const resolved = await new ResolveNotificationRecipientsUseCase(
    directory,
    lookupGranting("integration:view", "Admin")
  ).execute("cmp_001", "integration:view");

  assert.deepEqual(resolved, ["usr_ours"]);
  assert.deepEqual(directory.listedCompanies, ["cmp_001"]);
});

test("the permission is checked once per distinct role, not once per user", async () => {
  const directory = directoryOf(
    recipient("usr_1", "Admin"),
    recipient("usr_2", "Admin"),
    recipient("usr_3", "Admin"),
    recipient("usr_4", "Manager")
  );
  const lookup = lookupGranting("analytics:view", "Admin", "Manager");

  await new ResolveNotificationRecipientsUseCase(directory, lookup).execute("cmp_001", "analytics:view");

  assert.deepEqual(
    lookup.calls.map((call) => call.role).sort(),
    ["Admin", "Manager"],
    "four users sharing two roles must cost two permission lookups"
  );
});

test("the permission asked for is exactly the one the caller passed", async () => {
  const lookup = lookupGranting("integration:view", "Admin");

  await new ResolveNotificationRecipientsUseCase(directoryOf(recipient("usr_1", "Admin")), lookup).execute(
    "cmp_001",
    "integration:view"
  );

  assert.deepEqual(lookup.calls, [{ role: "Admin", permission: "integration:view" }]);
});

test("resolved userIds are unique and deterministically ordered", async () => {
  // A duplicated directory entry cannot happen through the deterministic id,
  // but resolution must not fan a notification out twice if one ever did.
  const duplicate = recipient("usr_b", "Admin");
  const directory = directoryOf(recipient("usr_c", "Admin"), duplicate, { ...duplicate }, recipient("usr_a", "Admin"));

  const resolved = await new ResolveNotificationRecipientsUseCase(
    directory,
    lookupGranting("analytics:view", "Admin")
  ).execute("cmp_001", "analytics:view");

  assert.deepEqual(resolved, ["usr_a", "usr_b", "usr_c"]);
});

test("a custom role resolves through the same lookup as a default one", async () => {
  // Milestone 22 lets a company map its own main-application role to an AI role
  // with its own permissions. Resolution asks the same question about it.
  const directory = directoryOf(recipient("usr_lead", "Operations Lead"), recipient("usr_intern", "Intern"));

  const resolved = await new ResolveNotificationRecipientsUseCase(
    directory,
    lookupGranting("integration:view", "Operations Lead")
  ).execute("cmp_001", "integration:view");

  assert.deepEqual(resolved, ["usr_lead"]);
});

test("execute never rejects when the directory read fails", async () => {
  const logged: unknown[] = [];
  const restore = silenceConsoleError((...args) => logged.push(args));

  try {
    const failing: NotificationRecipientRepository = {
      save: async () => undefined,
      findByUser: async () => null,
      listByCompany: async () => {
        throw new Error("firestore unavailable");
      }
    };

    const resolved = await new ResolveNotificationRecipientsUseCase(
      failing,
      lookupGranting("analytics:view", "Admin")
    ).execute("cmp_001", "analytics:view");

    assert.deepEqual(resolved, []);
  } finally {
    restore();
  }

  assert.match(JSON.stringify(logged[0]), /firestore unavailable/);
});

test("execute never rejects when the permission lookup fails", async () => {
  const restore = silenceConsoleError();

  try {
    const failing: PermissionLookup = {
      execute: async () => {
        throw new Error("redis and firestore both unavailable");
      }
    };

    const resolved = await new ResolveNotificationRecipientsUseCase(
      directoryOf(recipient("usr_1", "Admin")),
      failing
    ).execute("cmp_001", "analytics:view");

    assert.deepEqual(resolved, []);
  } finally {
    restore();
  }
});

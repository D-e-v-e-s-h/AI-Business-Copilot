import assert from "node:assert/strict";
import test from "node:test";

import type { Request, Response } from "express";

import type {
  NotificationRecipientObserver,
  ObservedIdentity
} from "../src/modules/notification-recipients/domain/ports/notification-recipient-observer.js";
import { observeNotificationRecipient } from "../src/shared/middleware/observe-recipient.middleware.js";
import { silenceConsoleError } from "./helpers/console.js";

/**
 * Milestone 25 — "Users are recorded when they make an authenticated request"
 * (Architecture_Design.excalidraw), under approved decision 5: *without
 * delaying or failing the business request*.
 *
 * Both halves of that sentence are asserted here, because they are the only
 * reason it is acceptable to put a Firestore write on the path of every
 * authenticated API call in the system.
 */

const user = { userId: "usr_001", companyId: "cmp_001", role: "Admin" };

const requestWith = (identity?: Record<string, unknown>): Request =>
  ({ user: identity }) as unknown as Request;

const response = {} as Response;

/** Resolves once `observe` has been called, so a detached write can be awaited. */
const recordingObserver = () => {
  const observed: ObservedIdentity[] = [];
  let settle: () => void;
  const called = new Promise<void>((resolve) => {
    settle = resolve;
  });

  const observer: NotificationRecipientObserver = {
    observe: async (identity: ObservedIdentity) => {
      observed.push(identity);
      settle();
    }
  };

  return { observer, observed, called };
};

test("the verified identity is recorded, and only its three directory fields", async () => {
  const { observer, observed, called } = recordingObserver();

  observeNotificationRecipient({ observer })(
    requestWith({ ...user, email: "admin@example.com" }),
    response,
    () => undefined
  );
  await called;

  // `email` is parsed by auth.middleware and deliberately never forwarded: "No
  // email, phone number, credentials, or other PII is stored."
  assert.deepEqual(observed, [{ companyId: "cmp_001", userId: "usr_001", role: "Admin" }]);
});

test("next() runs before the observation, so the request is never behind a write", async () => {
  const order: string[] = [];
  let settle: () => void;
  const called = new Promise<void>((resolve) => {
    settle = resolve;
  });

  const observer: NotificationRecipientObserver = {
    observe: async () => {
      order.push("observe");
      settle();
    }
  };

  observeNotificationRecipient({ observer })(requestWith(user), response, () => {
    order.push("next");
  });

  // The synchronous part of the middleware has already finished by this line.
  assert.deepEqual(order, ["next"], "next() must be called before any observation work begins");

  await called;
  assert.deepEqual(order, ["next", "observe"]);
});

test("an observer that rejects cannot fail the request", async () => {
  const restore = silenceConsoleError();
  let nexted = false;

  try {
    const observer: NotificationRecipientObserver = {
      observe: async () => {
        throw new Error("firestore unavailable");
      }
    };

    observeNotificationRecipient({ observer })(requestWith(user), response, () => {
      nexted = true;
    });

    // Let the detached promise settle. An unhandled rejection here would take
    // the process down rather than one request, which is why the middleware
    // carries its own catch on top of the port's never-rejects contract.
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    restore();
  }

  assert.equal(nexted, true);
});

test("an observer that throws synchronously cannot fail the request either", async () => {
  const restore = silenceConsoleError();
  let nexted = false;

  try {
    const observer = {
      observe: () => {
        throw new Error("thrown before the promise");
      }
    } as unknown as NotificationRecipientObserver;

    observeNotificationRecipient({ observer })(requestWith(user), response, () => {
      nexted = true;
    });

    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    restore();
  }

  assert.equal(nexted, true);
});

test("an unauthenticated request observes nothing and still continues", async () => {
  const observer: NotificationRecipientObserver = {
    observe: async () => assert.fail("there is no verified identity to record")
  };
  let nexted = false;

  observeNotificationRecipient({ observer })(requestWith(undefined), response, () => {
    nexted = true;
  });

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(nexted, true);
});

test("a failed observation is logged with identifiers and the message only", async () => {
  const logged: unknown[] = [];
  const restore = silenceConsoleError((...args) => logged.push(args));

  try {
    const observer: NotificationRecipientObserver = {
      observe: async () => {
        throw new Error("firestore unavailable");
      }
    };

    observeNotificationRecipient({ observer })(requestWith(user), response, () => undefined);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    restore();
  }

  const message = JSON.stringify(logged[0]);
  assert.match(message, /cmp_001/);
  assert.match(message, /usr_001/);
  assert.match(message, /firestore unavailable/);
  assert.doesNotMatch(message, /Bearer|token/i);
});

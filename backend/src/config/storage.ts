import { z } from "zod";

/**
 * Firebase Cloud Storage configuration for report persistence (Milestone 27).
 *
 * Declared here rather than inline in `config/env.ts` so it can be validated in
 * tests without importing the environment module, which exits the process on
 * invalid configuration — the `config/whatsapp.ts`, `config/queue.ts` and
 * `config/embedding.ts` precedent.
 *
 * Unlike WhatsApp, this is **required**, not opt-in. The Excalidraw states
 * "Store Report is a required step and cannot proceed without a configured
 * storage bucket", and storage gates delivery — so a deployment without a
 * bucket could not generate a report at all. Failing at startup with a named
 * variable is far better than failing every morning inside a worker.
 */

/**
 * A Cloud Storage bucket name, not a URL: `my-project.appspot.com` or
 * `my-project.firebasestorage.app`. Rejecting a scheme explicitly is worth the
 * line — `gs://bucket` and `https://…` are the two things an operator is most
 * likely to paste, and both fail deep inside the SDK with a far worse message.
 */
export const firebaseStorageBucketSchema = z
  .string()
  .trim()
  .min(1, "FIREBASE_STORAGE_BUCKET is required")
  .refine((value) => !value.includes("://"), {
    message: "FIREBASE_STORAGE_BUCKET must be a bucket name, not a URL (no gs:// or https:// prefix)"
  })
  .refine((value) => !value.includes("/"), {
    message: "FIREBASE_STORAGE_BUCKET must be a bucket name only, without a path"
  });

export type StorageEnvironment = {
  FIREBASE_STORAGE_BUCKET: string;
};

export type StorageConfig = {
  bucket: string;
};

/** Pure: reads already-validated environment values. */
export const resolveStorageConfig = (source: StorageEnvironment): StorageConfig => ({
  bucket: source.FIREBASE_STORAGE_BUCKET
});

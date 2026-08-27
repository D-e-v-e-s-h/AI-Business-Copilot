import { getStorage } from "firebase-admin/storage";

import { env } from "../../config/env.js";
import { resolveStorageConfig } from "../../config/storage.js";
import { firebaseApp } from "../firestore/client.js";
import type { ReportStorageBucket } from "./firebase-report-storage.js";

/**
 * The Cloud Storage bucket generated report PDFs are written to.
 *
 * Reuses the single Firebase Admin app that `infrastructure/firestore/client.ts`
 * initializes, so there is exactly one `initializeApp` in the process and no
 * second set of credentials. The bucket name is passed per call rather than
 * through the app's `storageBucket` option, which keeps that initialization to
 * one responsibility and makes the source of the name explicit here.
 *
 * The SDK's `Bucket` is structurally wider than `ReportStorageBucket`; the cast
 * narrows it to the two methods the adapter actually uses, which is what lets
 * `FirebaseReportStorage` be tested with a plain object.
 */
export const reportStorageBucket: ReportStorageBucket = getStorage(firebaseApp).bucket(
  resolveStorageConfig(env).bucket
) as unknown as ReportStorageBucket;

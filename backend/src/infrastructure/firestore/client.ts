import { applicationDefault, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

import { env } from "../../config/env.js";

/**
 * The single Firebase Admin app for the process. Exported so
 * `infrastructure/storage/client.ts` can reach Cloud Storage through the same
 * initialization rather than starting a second one.
 */
export const firebaseApp: App =
  getApps()[0] ??
  initializeApp({
    credential: applicationDefault(),
    projectId: env.FIREBASE_PROJECT_ID
  });

export const firestore: Firestore = getFirestore(firebaseApp);

import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestorePermissionRepository } from "../../infrastructure/firestore/repository/permission.repository.js";
import { redis } from "../../infrastructure/redis/client.js";
import { CachedPermissionRepository } from "../../infrastructure/redis/permission-cache.repository.js";
import { CheckPermissionUseCase, type PermissionChecker } from "./usecase/check-permission.usecase.js";

let checkPermissionUseCase: CheckPermissionUseCase | undefined;

/**
 * Lazily-built composition root for the ai-permissions module's enforcement path.
 * Deliberately not constructed at module import time so that consumers (the
 * authorization middleware) can defer importing this file until it is actually
 * needed, keeping Firestore/Redis wiring out of code paths that inject a fake.
 */
export const getCheckPermissionUseCase = (): PermissionChecker => {
  checkPermissionUseCase ??= new CheckPermissionUseCase(
    new CachedPermissionRepository(new FirestorePermissionRepository(firestore), redis)
  );

  return checkPermissionUseCase;
};

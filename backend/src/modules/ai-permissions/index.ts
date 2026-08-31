import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreAiPermissionRepository } from "../../infrastructure/firestore/repository/ai-permission.repository.js";
import { FirestorePermissionRepository } from "../../infrastructure/firestore/repository/permission.repository.js";
import { cacheRedis } from "../../infrastructure/redis/client.js";
import { CachedPermissionRepository } from "../../infrastructure/redis/permission-cache.repository.js";
import { getGetAiRoleUseCase, getPermissionCacheInvalidator } from "../ai-roles/index.js";
import type { AiPermissionRepository } from "./domain/repository/ai-permission.repository.js";
import { CheckPermissionUseCase, type PermissionChecker } from "./usecase/check-permission.usecase.js";
import { GetRolePermissionsUseCase } from "./usecase/get-role-permissions.usecase.js";
import { ListAvailablePermissionsUseCase } from "./usecase/list-available-permissions.usecase.js";
import { UpdateRolePermissionsUseCase } from "./usecase/update-role-permissions.usecase.js";

let checkPermissionUseCase: CheckPermissionUseCase | undefined;
let aiPermissionRepository: AiPermissionRepository | undefined;

/**
 * Lazily-built composition root for the ai-permissions module's enforcement path.
 * Deliberately not constructed at module import time so that consumers (the
 * authorization middleware) can defer importing this file until it is actually
 * needed, keeping Firestore/Redis wiring out of code paths that inject a fake.
 */
export const getCheckPermissionUseCase = (): PermissionChecker => {
  checkPermissionUseCase ??= new CheckPermissionUseCase(
    new CachedPermissionRepository(new FirestorePermissionRepository(firestore), cacheRedis)
  );

  return checkPermissionUseCase;
};

/**
 * Milestone 22 — the management side of the same two collections. Kept in the
 * same composition root but deliberately separate from the enforcement wiring
 * above: `getCheckPermissionUseCase` is on the hot path of every authorized
 * request and its `CachedPermissionRepository` instance must stay a singleton,
 * whereas these are built per request like every other module's use cases.
 */
const getAiPermissionRepository = (): AiPermissionRepository => {
  aiPermissionRepository ??= new FirestoreAiPermissionRepository(firestore);

  return aiPermissionRepository;
};

export const getListAvailablePermissionsUseCase = (): ListAvailablePermissionsUseCase =>
  new ListAvailablePermissionsUseCase();

/**
 * The role lookup is the ai-roles module's own `GetAiRoleUseCase`, wired in
 * through the structural `AiRoleLookup` port — so the "missing role and another
 * company's role are the same 404" rule has exactly one implementation.
 */
export const getGetRolePermissionsUseCase = (): GetRolePermissionsUseCase =>
  new GetRolePermissionsUseCase(getGetAiRoleUseCase(), getAiPermissionRepository());

export const getUpdateRolePermissionsUseCase = (): UpdateRolePermissionsUseCase =>
  new UpdateRolePermissionsUseCase(getGetAiRoleUseCase(), getAiPermissionRepository(), getPermissionCacheInvalidator());

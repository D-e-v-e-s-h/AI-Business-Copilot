import { firestore } from "../../infrastructure/firestore/client.js";
import { FirestoreAiRoleRepository } from "../../infrastructure/firestore/repository/ai-role.repository.js";
import { cacheRedis } from "../../infrastructure/redis/client.js";
import { RedisPermissionCacheInvalidator } from "../../infrastructure/redis/permission-cache.repository.js";
import type { PermissionCacheInvalidator } from "../ai-permissions/domain/ports/permission-cache-invalidator.js";
import type { AiRoleRepository } from "./domain/repository/ai-role.repository.js";
import { ActivateAiRoleUseCase } from "./usecase/activate-ai-role.usecase.js";
import { CreateAiRoleUseCase } from "./usecase/create-ai-role.usecase.js";
import { DeactivateAiRoleUseCase } from "./usecase/deactivate-ai-role.usecase.js";
import { GetAiRoleUseCase } from "./usecase/get-ai-role.usecase.js";
import { ListAiRolesUseCase } from "./usecase/list-ai-roles.usecase.js";
import { UpdateAiRoleUseCase } from "./usecase/update-ai-role.usecase.js";

let aiRoleRepository: AiRoleRepository | undefined;
let cacheInvalidator: PermissionCacheInvalidator | undefined;

/**
 * Lazily-built composition root, deliberately not constructed at module import
 * time so the controllers can defer importing this file until a request
 * actually needs it — keeping Firestore and Redis wiring out of code paths that
 * inject fakes. The established pattern of every other module's `index.ts`.
 */
const getAiRoleRepository = (): AiRoleRepository => {
  aiRoleRepository ??= new FirestoreAiRoleRepository(firestore);

  return aiRoleRepository;
};

/**
 * Shared with the ai-permissions module's own composition root through the
 * `PermissionCacheInvalidator` port. Both modules must drop the *same* Redis
 * key, so there is one adapter and one definition of the key.
 */
export const getPermissionCacheInvalidator = (): PermissionCacheInvalidator => {
  cacheInvalidator ??= new RedisPermissionCacheInvalidator(cacheRedis);

  return cacheInvalidator;
};

export const getCreateAiRoleUseCase = (): CreateAiRoleUseCase =>
  new CreateAiRoleUseCase(getAiRoleRepository(), getPermissionCacheInvalidator());

export const getListAiRolesUseCase = (): ListAiRolesUseCase => new ListAiRolesUseCase(getAiRoleRepository());

export const getGetAiRoleUseCase = (): GetAiRoleUseCase => new GetAiRoleUseCase(getAiRoleRepository());

export const getUpdateAiRoleUseCase = (): UpdateAiRoleUseCase =>
  new UpdateAiRoleUseCase(getAiRoleRepository(), getPermissionCacheInvalidator());

export const getActivateAiRoleUseCase = (): ActivateAiRoleUseCase =>
  new ActivateAiRoleUseCase(getAiRoleRepository(), getPermissionCacheInvalidator());

export const getDeactivateAiRoleUseCase = (): DeactivateAiRoleUseCase =>
  new DeactivateAiRoleUseCase(getAiRoleRepository(), getPermissionCacheInvalidator());

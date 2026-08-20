import type { PermissionRepository } from "../domain/repository/permission.repository.js";

export type CheckPermissionInput = {
  companyId: string;
  role: string;
  permission: string;
};

export interface PermissionChecker {
  execute(input: CheckPermissionInput): Promise<boolean>;
}

export class CheckPermissionUseCase implements PermissionChecker {
  public constructor(private readonly permissionRepository: PermissionRepository) {}

  public async execute(input: CheckPermissionInput): Promise<boolean> {
    const permissions = await this.permissionRepository.getPermissionsForRole(input.companyId, input.role);

    return permissions.includes(input.permission);
  }
}

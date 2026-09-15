"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type {
  Application,
  CreateApplicationRequest,
  GenerateToolsResult,
  TestConnectionResult,
  UpdateApplicationRequest
} from "@copilot/types";

import { useToast } from "../providers/toast-provider";
import { queryKeys } from "./query-keys";
import { useIntegrationsApi } from "./use-integrations-api";

/**
 * The write half of the Applications feature.
 *
 * Two things are handled once here rather than at each call site: every success
 * invalidates the caches the change actually affects, and every failure becomes
 * a toast carrying the backend's own message and the request id it logged the
 * failure under. A validation failure is the exception — the form renders those
 * against their fields, so re-reporting them as a toast would say the same thing
 * twice, in the less useful place.
 */

/** Turns any thrown value into a message a user can act on. */
export const toErrorMessage = (error: unknown): string =>
  error instanceof ApiError || error instanceof Error ? error.message : "Something went wrong.";

const requestIdOf = (error: unknown): string | null => (error instanceof ApiError ? error.requestId : null);

export const isValidationError = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.code === "VALIDATION_ERROR";

const useApplicationMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  options: { successMessage?: (result: TResult, variables: TVariables) => string | null } = {}
): UseMutationResult<TResult, unknown, TVariables> => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      // Invalidate every list page and filter, plus the detail: a rename or a
      // status change alters both, and which page a row lands on can change too.
      await queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });

      const message = options.successMessage?.(result, variables);

      if (message !== null && message !== undefined) {
        showToast({ tone: "success", message });
      }
    },
    onError: (error) => {
      if (isValidationError(error)) {
        return;
      }

      showToast({ tone: "error", message: toErrorMessage(error), requestId: requestIdOf(error) });
    }
  });
};

export const useCreateApplication = (): UseMutationResult<Application, unknown, CreateApplicationRequest> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (body: CreateApplicationRequest) => api.create(body), {
    successMessage: (application) =>
      `"${application.applicationName}" was created. Generate its tools to activate it.`
  });
};

export const useUpdateApplication = (
  integrationId: string
): UseMutationResult<Application, unknown, UpdateApplicationRequest> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (body: UpdateApplicationRequest) => api.update(integrationId, body), {
    successMessage: (application) => `"${application.applicationName}" was updated.`
  });
};

export const useActivateApplication = (): UseMutationResult<Application, unknown, string> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (integrationId: string) => api.activate(integrationId), {
    successMessage: (application) => `"${application.applicationName}" is now active.`
  });
};

export const useDeactivateApplication = (): UseMutationResult<Application, unknown, string> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (integrationId: string) => api.deactivate(integrationId), {
    successMessage: (application) => `"${application.applicationName}" is now inactive.`
  });
};

/**
 * A *successful* request can still report a failed connection: the endpoint
 * answers 200 with `{ success: false }` when the customer's API refused. The
 * result is rendered in place rather than toasted, so it stays on screen beside
 * the application it describes.
 */
export const useTestConnection = (): UseMutationResult<TestConnectionResult, unknown, string> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (integrationId: string) => api.testConnection(integrationId), {
    successMessage: () => null
  });
};

export const useGenerateTools = (): UseMutationResult<GenerateToolsResult, unknown, string> => {
  const api = useIntegrationsApi();

  return useApplicationMutation(async (integrationId: string) => api.generateTools(integrationId), {
    successMessage: (result) =>
      `${result.toolsGenerated} tool${result.toolsGenerated === 1 ? "" : "s"} generated. Status is now ${result.integration.status}.`
  });
};

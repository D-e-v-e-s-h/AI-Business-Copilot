"use client";

import { useMutation, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { ApiError } from "@copilot/api-client";
import type { CreateReportSettingsRequest, Report, ReportSettings, UpdateReportSettingsRequest } from "@copilot/types";

import { useToast } from "../providers/toast-provider";
import { toErrorMessage } from "./use-application-mutations";
import { queryKeys } from "./query-keys";
import { useReportSettingsApi, useReportsApi } from "./use-reports-api";

/**
 * The write half of Reports, which is only ever the settings: there is no
 * create, re-send or regenerate for a report itself, because the backend defines
 * no route for one.
 *
 * As in Applications, two things happen once here rather than at each call site:
 * a success invalidates the caches the change actually affects, and a failure
 * becomes a toast carrying the backend's own message and the request id it
 * logged under. A validation failure is the exception — the form renders those
 * against their fields, so a toast would repeat them in the less useful place.
 */

const requestIdOf = (error: unknown): string | null => (error instanceof ApiError ? error.requestId : null);

const useReportSettingsMutation = <TVariables>(
  mutationFn: (variables: TVariables) => Promise<ReportSettings>,
  successMessage: (result: ReportSettings) => string
): UseMutationResult<ReportSettings, unknown, TVariables> => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn,
    onSuccess: async (settings) => {
      // The settings cache is keyed by applicationId, which the result carries,
      // so the exact entry is invalidated rather than the whole namespace.
      await queryClient.invalidateQueries({
        queryKey: queryKeys.reportSettings.detail(settings.applicationId)
      });

      showToast({ tone: "success", message: successMessage(settings) });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "VALIDATION_ERROR") {
        return;
      }

      showToast({ tone: "error", message: toErrorMessage(error), requestId: requestIdOf(error) });
    }
  });
};

export const useCreateReportSettings = (): UseMutationResult<
  ReportSettings,
  unknown,
  CreateReportSettingsRequest
> => {
  const api = useReportSettingsApi();

  return useReportSettingsMutation(
    async (body: CreateReportSettingsRequest) => api.create(body),
    (settings) =>
      settings.isEnabled
        ? `Scheduled reporting is on. The next report runs at ${settings.reportTime} ${settings.timezone}.`
        : "Report settings were saved. Scheduled reporting is off."
  );
};

export interface UpdateReportSettingsVariables {
  reportSettingId: string;
  body: UpdateReportSettingsRequest;
}

export const useUpdateReportSettings = (): UseMutationResult<
  ReportSettings,
  unknown,
  UpdateReportSettingsVariables
> => {
  const api = useReportSettingsApi();

  return useReportSettingsMutation(
    async ({ reportSettingId, body }: UpdateReportSettingsVariables) => api.update(reportSettingId, body),
    (settings) =>
      settings.isEnabled
        ? `Report settings were updated. Reports run at ${settings.reportTime} ${settings.timezone}.`
        : "Report settings were updated. Scheduled reporting is off."
  );
};

/**
 * Downloading is a mutation rather than a query: it is an action the user takes,
 * it produces no cache entry, and re-running it must re-fetch rather than answer
 * from memory — a stored PDF is several hundred kilobytes and there is no reason
 * to keep one alive.
 *
 * The request has to go through the API client because the endpoint is
 * authenticated by a Bearer header; a plain `<a href>` sends no Authorization
 * header and would be answered 401. So the bytes are fetched, wrapped in an
 * object URL and handed to the browser through a synthetic anchor click.
 *
 * The filename comes from the report record rather than from
 * `Content-Disposition`: that header is not in the backend's
 * `CORS_EXPOSED_RESPONSE_HEADERS`, so a cross-origin dashboard cannot read it,
 * and `fileName` is already on every row of the listing.
 */
export const useDownloadReport = (): UseMutationResult<void, unknown, Report> => {
  const api = useReportsApi();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (report: Report) => {
      const blob = await api.download(report.reportId);
      const objectUrl = URL.createObjectURL(blob);

      try {
        const anchor = document.createElement("a");

        anchor.href = objectUrl;
        anchor.download = report.fileName;
        anchor.rel = "noopener";
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        // Released on the next frame rather than immediately: revoking before
        // the browser has started the download cancels it in some engines.
        setTimeout(() => {
          URL.revokeObjectURL(objectUrl);
        }, 0);
      }
    },
    onError: (error) => {
      showToast({ tone: "error", message: toErrorMessage(error), requestId: requestIdOf(error) });
    }
  });
};

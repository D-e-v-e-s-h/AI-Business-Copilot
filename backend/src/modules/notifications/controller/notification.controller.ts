import type { Request, RequestHandler } from "express";

import type { AuthenticatedUser } from "../../../shared/middleware/auth.middleware.js";
import type { ListNotificationsQuery } from "../dto/list-notifications.query.js";
import type { NotificationIdParams } from "../dto/notification-id.params.js";
import { toNotificationResponse } from "../dto/notification.response.js";
import type { DeleteAllNotificationsUseCase } from "../usecase/delete-all-notifications.usecase.js";
import type { DeleteNotificationUseCase } from "../usecase/delete-notification.usecase.js";
import type { GetNotificationUseCase } from "../usecase/get-notification.usecase.js";
import type { ListNotificationsUseCase } from "../usecase/list-notifications.usecase.js";
import type { MarkAllNotificationsReadUseCase } from "../usecase/mark-all-notifications-read.usecase.js";
import type { MarkNotificationReadUseCase } from "../usecase/mark-notification-read.usecase.js";

// req.user is guaranteed by authenticateJwt, which always runs before these controllers.
const currentUser = (request: Request): AuthenticatedUser => request.user as AuthenticatedUser;

/** Ownership always comes from the JWT — never from the body, query, or route. */
const ownerOf = (request: Request): { companyId: string; userId: string } => {
  const user = currentUser(request);

  return { companyId: user.companyId, userId: user.userId };
};

// Pick<Class, "execute"> keeps these structurally typed, like every other
// controller in the codebase, so tests can inject a plain fake instead of a real
// class instance backed by real infrastructure.
export const listNotificationsController = (listNotifications?: Pick<ListNotificationsUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = listNotifications ?? (await import("../index.js")).getListNotificationsUseCase();
    const query = request.validated.query as ListNotificationsQuery;

    const result = await useCase.execute({
      owner: ownerOf(request),
      isRead: query.isRead,
      page: query.page,
      limit: query.limit
    });

    response.status(200).json({
      success: true,
      message: "Notifications fetched successfully",
      data: result.items.map(toNotificationResponse),
      pagination: { page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages },
      // Decision D7. Outside `pagination` because it describes the owner's whole
      // collection, not the page — it does not change as the client pages or
      // filters, which is exactly what makes it usable as a badge count.
      unreadCount: result.unreadCount
    });
  };

export const getNotificationController = (getNotification?: Pick<GetNotificationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = getNotification ?? (await import("../index.js")).getGetNotificationUseCase();
    const params = request.validated.params as NotificationIdParams;

    const notification = await useCase.execute(ownerOf(request), params.notificationId);

    response.status(200).json({
      success: true,
      message: "Notification fetched successfully",
      data: toNotificationResponse(notification)
    });
  };

export const markNotificationReadController = (
  markNotificationRead?: Pick<MarkNotificationReadUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = markNotificationRead ?? (await import("../index.js")).getMarkNotificationReadUseCase();
    const params = request.validated.params as NotificationIdParams;

    const notification = await useCase.execute(ownerOf(request), params.notificationId);

    response.status(200).json({
      success: true,
      message: "Notification marked as read",
      data: toNotificationResponse(notification)
    });
  };

export const markAllNotificationsReadController = (
  markAllNotificationsRead?: Pick<MarkAllNotificationsReadUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = markAllNotificationsRead ?? (await import("../index.js")).getMarkAllNotificationsReadUseCase();

    const result = await useCase.execute(ownerOf(request));

    response.status(200).json({
      success: true,
      message: "All notifications marked as read",
      data: { updatedCount: result.updatedCount }
    });
  };

export const deleteNotificationController = (deleteNotification?: Pick<DeleteNotificationUseCase, "execute">): RequestHandler =>
  async (request, response) => {
    const useCase = deleteNotification ?? (await import("../index.js")).getDeleteNotificationUseCase();
    const params = request.validated.params as NotificationIdParams;

    const notification = await useCase.execute(ownerOf(request), params.notificationId);

    response.status(200).json({
      success: true,
      message: "Notification deleted successfully",
      data: toNotificationResponse(notification)
    });
  };

export const deleteAllNotificationsController = (
  deleteAllNotifications?: Pick<DeleteAllNotificationsUseCase, "execute">
): RequestHandler =>
  async (request, response) => {
    const useCase = deleteAllNotifications ?? (await import("../index.js")).getDeleteAllNotificationsUseCase();

    const result = await useCase.execute(ownerOf(request));

    response.status(200).json({
      success: true,
      message: "All notifications deleted successfully",
      data: { deletedCount: result.deletedCount }
    });
  };

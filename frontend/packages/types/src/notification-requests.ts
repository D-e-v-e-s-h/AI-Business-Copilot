/**
 * Request shapes for the Notification APIs, mirroring the backend's Zod DTOs
 * exactly. Those DTOs are `.strict()`, so an extra parameter is a 400 rather
 * than one quietly ignored - which is why this is modelled rather than left as
 * a loose record.
 *
 * Only the listing has one. `PATCH /api/notifications/read-all` and
 * `DELETE /api/notifications` validate against `z.object({}).strict()`: their
 * entire scope is "the logged-in user", which comes from the token, so there is
 * nothing to send and anything sent is rejected. No request type is declared for
 * them, because the correct request carries no data at all.
 */

export interface ListNotificationsQuery {
  /**
   * Sent as the literal `true`/`false` the backend's string enum accepts.
   *
   * Omit it for "any". The DTO is strict and rejects `isRead=`, so "no filter"
   * has to mean "no parameter" - and `false` is a real filter that must survive
   * the trip, not be mistaken for an absent one.
   */
  isRead?: boolean;
  page?: number;
  limit?: number;
}

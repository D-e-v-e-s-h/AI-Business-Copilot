/**
 * Decides whether an observed identity should be written to Firestore right
 * now, so the directory is refreshed periodically rather than on every single
 * authenticated request.
 *
 * Without this, recording would add one Firestore read plus one write to every
 * API call in the system — a permanent cost on the hot path to maintain a
 * collection that only needs to be roughly current. The Milestone 7 permission
 * cache solves the mirror-image problem with the same tool and the same TTL.
 *
 * **`shouldRecord` never rejects.** A throttle that throws would push the
 * failure into the request path it exists to protect.
 */
export interface RecipientObservationThrottle {
  /**
   * True when this company/user/role combination has not been recorded within
   * the throttle window. Implementations key on the role as well as the user so
   * a role *change* is recorded immediately instead of waiting out the window —
   * recipient resolution filters by permission, and permissions follow the
   * role.
   */
  shouldRecord(companyId: string, userId: string, role: string): Promise<boolean>;
}

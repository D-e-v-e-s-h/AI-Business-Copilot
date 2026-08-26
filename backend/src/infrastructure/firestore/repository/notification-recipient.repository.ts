import { computeRecipientId } from "../../../modules/notification-recipients/domain/entities/notification-recipient.entity.js";
import type { NotificationRecipient } from "../../../modules/notification-recipients/domain/entities/notification-recipient.entity.js";
import type { NotificationRecipientRepository } from "../../../modules/notification-recipients/domain/repository/notification-recipient.repository.js";

const NOTIFICATION_RECIPIENTS_COLLECTION = "notification_recipients";

export interface NotificationRecipientFirestoreDocumentSnapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface NotificationRecipientFirestoreQuerySnapshot {
  docs: ReadonlyArray<NotificationRecipientFirestoreDocumentSnapshot>;
}

export interface NotificationRecipientFirestoreDocumentRef {
  set(data: Record<string, unknown>): Promise<unknown>;
  get(): Promise<NotificationRecipientFirestoreDocumentSnapshot>;
}

export interface NotificationRecipientFirestoreQuery {
  where(field: string, op: "==", value: unknown): NotificationRecipientFirestoreQuery;
  get(): Promise<NotificationRecipientFirestoreQuerySnapshot>;
}

export interface NotificationRecipientFirestoreCollection extends NotificationRecipientFirestoreQuery {
  doc(id: string): NotificationRecipientFirestoreDocumentRef;
}

export interface NotificationRecipientFirestoreClient {
  collection(name: string): NotificationRecipientFirestoreCollection;
}

/**
 * Firestore-backed `NotificationRecipientRepository` over the frozen
 * `notification_recipients` collection, following the established narrow
 * structural client pattern: only `"=="` is declared, so this repository
 * cannot issue a range filter and therefore introduces no composite index
 * requirement (`test/firestore-indexes.test.ts` asserts both halves of that).
 *
 * `findByUser` reads the document directly by its deterministic id rather than
 * querying — the id *is* `companyId` + `userId`, so a query would cost more and
 * tell us the same thing. The `companyId` on the stored document is still
 * re-checked afterwards: another company's recipient must read as absent even
 * in the impossible event of a hash collision, so tenant isolation never rests
 * on the id derivation being injective.
 */
export class FirestoreNotificationRecipientRepository implements NotificationRecipientRepository {
  public constructor(private readonly firestoreClient: NotificationRecipientFirestoreClient) {}

  public async save(recipient: NotificationRecipient): Promise<void> {
    await this.firestoreClient
      .collection(NOTIFICATION_RECIPIENTS_COLLECTION)
      .doc(recipient.recipientId)
      .set({ ...recipient });
  }

  public async findByUser(companyId: string, userId: string): Promise<NotificationRecipient | null> {
    const snapshot = await this.firestoreClient
      .collection(NOTIFICATION_RECIPIENTS_COLLECTION)
      .doc(computeRecipientId(companyId, userId))
      .get();

    if (!snapshot.exists) {
      return null;
    }

    const data = snapshot.data();

    if (!data || data.companyId !== companyId || data.userId !== userId) {
      return null;
    }

    return this.toEntity(data);
  }

  public async listByCompany(companyId: string): Promise<NotificationRecipient[]> {
    const snapshot = await this.firestoreClient
      .collection(NOTIFICATION_RECIPIENTS_COLLECTION)
      .where("companyId", "==", companyId)
      .get();

    return snapshot.docs
      .map((doc) => doc.data())
      .filter((data): data is Record<string, unknown> => Boolean(data))
      .map((data) => this.toEntity(data));
  }

  private toEntity(data: Record<string, unknown>): NotificationRecipient {
    return data as unknown as NotificationRecipient;
  }
}

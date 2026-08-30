/**
 * One in-memory stand-in for Firestore, shared by the Milestone 17 integration
 * tests.
 *
 * Each Firestore repository declares its own narrow structural client interface
 * (integrations and report_settings need only `"=="`, analytics and activity
 * logs also need `">="`/`"<="`, conversations additionally need `"in"`,
 * notifications additionally need document `delete()`). This fake implements
 * the superset, so a single instance can back several repositories at once —
 * which is the point: an integration test needs the Reports pipeline and the
 * Analytics read APIs to be looking at the same store, exactly as they would in
 * production.
 *
 * Milestone 30 added `orderBy`, `offset` and `count()`, because the eight
 * pushed-down list methods now ask Firestore to order, paginate and count
 * rather than doing it in memory. Two behaviours are modelled deliberately
 * rather than approximated, because tests depend on them:
 *
 *  - **A document missing an ordered field is excluded from the result** — not
 *    sorted last. That is what real Firestore does, and it is the whole content
 *    of Milestone 30's decision D1.
 *  - **`__name__` is an implicit final sort key**, in the direction of the last
 *    explicit `orderBy`. Document id equals entity id in every collection, so
 *    this is what supplies the `activityLogId` / `notificationId` / `messageId`
 *    tie-breakers without them being named in any query or index.
 *
 * Documents are cloned on write and on read so a test cannot accidentally
 * observe a mutation that Firestore itself would never have persisted.
 */

export type FirestoreWhereOperator = "==" | ">=" | "<=" | "in";

export type FirestoreDirection = "asc" | "desc";

type Filter = { field: string; op: FirestoreWhereOperator; value: unknown };

type Order = { field: string; direction: FirestoreDirection };

/** The implicit final sort key Firestore appends to every ordered query. */
const DOCUMENT_ID_FIELD = "__name__";

const clone = (data: Record<string, unknown>): Record<string, unknown> => structuredClone(data);

const matches = (data: Record<string, unknown>, filter: Filter): boolean => {
  const actual = data[filter.field];

  if (filter.op === "==") {
    return actual === filter.value;
  }

  // Milestone 30: the conversations listing excludes DELETED with
  // `where("status", "in", [...])`, because an inequality on `status` would
  // force `status` to be the first orderBy and make the lastMessageAt ordering
  // unexpressible.
  if (filter.op === "in") {
    return Array.isArray(filter.value) && filter.value.includes(actual);
  }

  // Firestore's range operators are used here for the analytics date range and
  // the activity-log createdAt range, where both sides are strings that compare
  // correctly lexicographically.
  if (typeof actual !== "string" || typeof filter.value !== "string") {
    return false;
  }

  return filter.op === ">=" ? actual >= filter.value : actual <= filter.value;
};

const compareValues = (left: unknown, right: unknown): number => {
  if (typeof left === "string" && typeof right === "string") {
    return left < right ? -1 : left > right ? 1 : 0;
  }

  if (typeof left === "number" && typeof right === "number") {
    return left - right;
  }

  return String(left) < String(right) ? -1 : String(left) > String(right) ? 1 : 0;
};

type Entry = { id: string; data: Record<string, unknown> };

/** Firestore omits a document that lacks any field the query orders by. */
const hasEveryOrderedField = (entry: Entry, orders: readonly Order[]): boolean =>
  orders.every((order) => order.field === DOCUMENT_ID_FIELD || entry.data[order.field] !== undefined);

const valueFor = (entry: Entry, field: string): unknown =>
  field === DOCUMENT_ID_FIELD ? entry.id : entry.data[field];

const compareEntries = (orders: readonly Order[]) => (left: Entry, right: Entry): number => {
  for (const order of orders) {
    const result = compareValues(valueFor(left, order.field), valueFor(right, order.field));

    if (result !== 0) {
      return order.direction === "desc" ? -result : result;
    }
  }

  return 0;
};

class FakeCollection {
  public constructor(
    private readonly documents: Map<string, Record<string, unknown>>,
    private readonly filters: readonly Filter[] = [],
    private readonly orders: readonly Order[] = [],
    private readonly skip = 0,
    private readonly maximum?: number
  ) {}

  private with(changes: {
    filters?: readonly Filter[];
    orders?: readonly Order[];
    skip?: number;
    maximum?: number;
  }): FakeCollection {
    return new FakeCollection(
      this.documents,
      changes.filters ?? this.filters,
      changes.orders ?? this.orders,
      changes.skip ?? this.skip,
      changes.maximum ?? this.maximum
    );
  }

  public doc(id: string) {
    return {
      set: async (data: Record<string, unknown>): Promise<void> => {
        this.documents.set(id, clone(data));
      },
      // Milestone 35: a field-level write that merges into the existing
      // document and leaves every other field alone — which is the property
      // the conversation `touch` relies on. Firestore rejects an update to a
      // missing document rather than creating one, and so does this.
      update: async (data: Record<string, unknown>): Promise<void> => {
        const existing = this.documents.get(id);

        if (existing === undefined) {
          throw new Error(`No document to update: ${id}`);
        }

        this.documents.set(id, { ...clone(existing), ...clone(data) });
      },
      get: async () => {
        const data = this.documents.get(id);

        return { exists: data !== undefined, data: () => (data ? clone(data) : undefined) };
      },
      // Milestone 21: the notifications repository is the only one that hard
      // deletes (decision D6). Firestore's own `delete()` is a no-op on a
      // missing document, so this mirrors that rather than throwing.
      delete: async (): Promise<void> => {
        this.documents.delete(id);
      }
    };
  }

  public where(field: string, op: FirestoreWhereOperator, value: unknown): FakeCollection {
    return this.with({ filters: [...this.filters, { field, op, value }] });
  }

  public orderBy(field: string, direction: FirestoreDirection = "asc"): FakeCollection {
    return this.with({ orders: [...this.orders, { field, direction }] });
  }

  public offset(count: number): FakeCollection {
    return this.with({ skip: count });
  }

  public limit(count: number): FakeCollection {
    return this.with({ maximum: count });
  }

  /**
   * Firestore's aggregation query. Counts the *filtered* set, ignoring
   * `offset`/`limit` exactly as the real one does — which is what makes it
   * usable for a pagination `total`.
   */
  public count() {
    return {
      get: async () => ({ data: () => ({ count: this.filtered().length }) })
    };
  }

  private filtered(): Entry[] {
    return [...this.documents.entries()]
      .map(([id, data]) => ({ id, data }))
      .filter((entry) => this.filters.every((filter) => matches(entry.data, filter)))
      .filter((entry) => hasEveryOrderedField(entry, this.orders));
  }

  private ordered(): Entry[] {
    const entries = this.filtered();

    if (this.orders.length === 0) {
      return entries;
    }

    const lastDirection = this.orders[this.orders.length - 1]!.direction;
    const withDocumentId: Order[] = [...this.orders, { field: DOCUMENT_ID_FIELD, direction: lastDirection }];

    return entries.sort(compareEntries(withDocumentId));
  }

  public async get() {
    const ordered = this.ordered();
    const skipped = this.skip > 0 ? ordered.slice(this.skip) : ordered;
    const limited = this.maximum === undefined ? skipped : skipped.slice(0, this.maximum);

    const docs = limited.map((entry) => ({
      id: entry.id,
      exists: true,
      data: () => clone(entry.data),
      // Firestore query snapshots expose per-field access as well as data();
      // the permission repository reads its documents that way.
      get: (field: string) => clone(entry.data)[field]
    }));

    return { empty: docs.length === 0, docs };
  }
}

export class FakeFirestore {
  private readonly collections = new Map<string, Map<string, Record<string, unknown>>>();

  /** Collection names touched, in order — lets a test assert which are used. */
  public readonly accessed: string[] = [];

  public collection(name: string): FakeCollection {
    this.accessed.push(name);

    let documents = this.collections.get(name);

    if (!documents) {
      documents = new Map();
      this.collections.set(name, documents);
    }

    return new FakeCollection(documents);
  }

  /** Direct store access for arranging fixtures and asserting persisted state. */
  public seed(collection: string, id: string, data: Record<string, unknown>): void {
    this.collection(collection);
    this.collections.get(collection)?.set(id, clone(data));
  }

  public documents(collection: string): Record<string, unknown>[] {
    return [...(this.collections.get(collection)?.values() ?? [])].map(clone);
  }

  public count(collection: string): number {
    return this.collections.get(collection)?.size ?? 0;
  }
}

/**
 * One in-memory stand-in for Firestore, shared by the Milestone 17 integration
 * tests.
 *
 * Each Firestore repository declares its own narrow structural client interface
 * (integrations and report_settings need only `"=="`, analytics and activity
 * logs also need `">="`/`"<="`, notifications additionally need document
 * `delete()`). This fake implements the superset, so a
 * single instance can back several repositories at once — which is the point:
 * an integration test needs the Reports pipeline and the Analytics read APIs to
 * be looking at the same store, exactly as they would in production.
 *
 * Documents are cloned on write and on read so a test cannot accidentally
 * observe a mutation that Firestore itself would never have persisted.
 */

export type FirestoreWhereOperator = "==" | ">=" | "<=";

type Filter = { field: string; op: FirestoreWhereOperator; value: unknown };

const clone = (data: Record<string, unknown>): Record<string, unknown> =>
  structuredClone(data);

const matches = (data: Record<string, unknown>, filter: Filter): boolean => {
  const actual = data[filter.field];

  if (filter.op === "==") {
    return actual === filter.value;
  }

  // Firestore's range operators are only used here for the analytics date
  // range, where both sides are YYYY-MM-DD strings that compare correctly
  // lexicographically.
  if (typeof actual !== "string" || typeof filter.value !== "string") {
    return false;
  }

  return filter.op === ">=" ? actual >= filter.value : actual <= filter.value;
};

class FakeCollection {
  public constructor(
    private readonly documents: Map<string, Record<string, unknown>>,
    private readonly filters: readonly Filter[] = [],
    private readonly maximum?: number
  ) {}

  public doc(id: string) {
    return {
      set: async (data: Record<string, unknown>): Promise<void> => {
        this.documents.set(id, clone(data));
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
    return new FakeCollection(this.documents, [...this.filters, { field, op, value }], this.maximum);
  }

  /**
   * Milestone 7's permission repository is the one that caps its queries with
   * `.limit(1)`; every other repository reads the whole filtered set and
   * paginates in memory.
   */
  public limit(count: number): FakeCollection {
    return new FakeCollection(this.documents, this.filters, count);
  }

  public async get() {
    const matching = [...this.documents.values()].filter((data) => this.filters.every((filter) => matches(data, filter)));
    const limited = this.maximum === undefined ? matching : matching.slice(0, this.maximum);

    const docs = limited.map((data) => ({
      exists: true,
      data: () => clone(data),
      // Firestore query snapshots expose per-field access as well as data();
      // the permission repository reads its documents that way.
      get: (field: string) => clone(data)[field]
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

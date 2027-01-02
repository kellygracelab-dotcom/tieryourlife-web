import assert from "node:assert/strict";
import { Timestamp, type Firestore } from "firebase-admin/firestore";

export type Data = Record<string, unknown>;
const valueOf = (value: unknown): unknown =>
  value instanceof Timestamp ? value.toMillis() : value;

/**
 * Enough of Firestore for the first screen's and the search pages' reads: where (==, >=, in),
 * orderBy, startAfter, limit, count, getAll, and only the fields asked for by
 * select or a field mask. Ties keep the order the documents were put in, as
 * document ids would. `reads.whole` names the lists read whole, `reads.masked` the ones
 * read by name with only some fields.
 */
export function fakeDb(
  tables: Record<string, [string, Data][]>,
  reads: { whole: string[]; masked?: string[] } = { whole: [] },
) {
  // A document put in place of another is a changed one, as Firestore's update time says.
  const versions = new WeakMap<Data, number>();
  let version = 0;
  const changed = (data: Data) => {
    if (!versions.has(data)) versions.set(data, ++version);
    return { seconds: versions.get(data)!, nanoseconds: 0 };
  };
  const snapshotOf = (id: string, whole: Data | undefined, fields?: readonly string[]) => {
    const data =
      whole === undefined || fields === undefined
        ? whole
        : Object.fromEntries(Object.entries(whole).filter(([field]) => fields.includes(field)));
    return {
      id,
      exists: whole !== undefined,
      updateTime: whole === undefined ? undefined : changed(whole),
      data: () => data,
      get: (field: string) => data?.[field],
    };
  };
  type Snap = ReturnType<typeof snapshotOf>;
  interface Query {
    filters: ((data: Data) => boolean)[];
    orders: [string, "asc" | "desc"][];
    after: string | null;
    max: number;
    fields?: readonly string[];
  }
  const run = (name: string, query: Query): Snap[] => {
    // As Firestore: a document without a field it is ordered by is not in the answer.
    const rows = (tables[name] ?? []).filter(
      ([, data]) =>
        query.filters.every((keep) => keep(data)) &&
        query.orders.every(([field]) => field === "__name__" || data[field] !== undefined),
    );
    const sorted = rows
      .map((row, index) => ({ row, index }))
      .sort((left, right) => {
        for (const [field, direction] of query.orders) {
          const of = ([id, data]: [string, Data]) =>
            (field === "__name__" ? id : valueOf(data[field])) as number | string;
          const [a, b] = [of(left.row), of(right.row)];
          if (a !== b) return (a < b ? -1 : 1) * (direction === "desc" ? -1 : 1);
        }
        return left.index - right.index;
      })
      .map(({ row }) => row);
    const from = query.after === null ? 0 : sorted.findIndex(([id]) => id === query.after) + 1;
    return sorted
      .slice(from, from + query.max)
      .map(([id, data]) => snapshotOf(id, data, query.fields));
  };
  const builder = (name: string, query: Query) => ({
    where: (field: string, op: string, value: unknown) =>
      builder(name, {
        ...query,
        filters: [
          ...query.filters,
          (data: Data) => {
            const have = valueOf(data[field]);
            if (op === "==") return have === valueOf(value);
            if (op === ">=") return typeof have === "number" && have >= (valueOf(value) as number);
            if (op === "in") return (value as unknown[]).includes(have);
            throw new Error(`no ${op}`);
          },
        ],
      }),
    orderBy: (field: string, direction: "asc" | "desc" = "asc") =>
      builder(name, { ...query, orders: [...query.orders, [field, direction]] }),
    startAfter: (doc: Snap) => {
      // As Firestore: the document has to hold what the query is ordered by.
      for (const [field] of query.orders)
        if (field !== "__name__") assert.notEqual(doc.get(field), undefined, field);
      return builder(name, { ...query, after: doc.id });
    },
    select: (...fields: string[]) => builder(name, { ...query, fields }),
    limit: (max: number) => builder(name, { ...query, max }),
    get: async () => ({ docs: run(name, query) }),
    count: () => ({
      get: async () => ({ data: () => ({ count: run(name, { ...query, max: Infinity }).length }) }),
    }),
    doc: (id: string) => ({
      get: async (fields?: readonly string[]) => {
        if (name === "publishedLists")
          (fields === undefined ? reads.whole : reads.masked)?.push(id);
        return snapshotOf(id, (tables[name] ?? []).find(([one]) => one === id)?.[1], fields);
      },
    }),
  });
  const db = {
    collection: (name: string) =>
      builder(name, { filters: [], orders: [], after: null, max: Infinity }),
    getAll: async (...asked: unknown[]) => {
      const last = asked.at(-1) as { fieldMask?: string[] };
      const refs = (last.fieldMask === undefined ? asked : asked.slice(0, -1)) as {
        get: (fields?: readonly string[]) => Promise<Snap>;
      }[];
      return Promise.all(refs.map((ref) => ref.get(last.fieldMask)));
    },
  };
  return db as unknown as Firestore;
}

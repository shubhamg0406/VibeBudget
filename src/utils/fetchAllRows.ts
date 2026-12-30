const PAGE_SIZE = 1000;

interface PageResult { data: unknown[] | null; error: unknown }
interface PageableQuery {
  order: (column: string, options?: { ascending?: boolean }) => PageableQuery;
  range: (from: number, to: number) => PromiseLike<PageResult>;
}

/**
 * Reads every row of a query. Supabase silently truncates a single response at the
 * project's "Max rows" setting (1,000 by default), so an unpaged select loses data.
 * Pages until an empty one, because that setting can also be lower than PAGE_SIZE.
 */
export const fetchAllRows = async <T>(makeQuery: () => unknown, orderBy = "id"): Promise<T[]> => {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await (makeQuery() as PageableQuery)
      .order(orderBy, { ascending: true })
      .range(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) return rows;
    rows.push(...(data as T[]));
  }
};

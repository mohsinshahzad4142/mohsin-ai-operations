import type { SupabaseClient } from '@supabase/supabase-js';

export type MockTableHandlers = {
  select?: (state: MockQueryState) => { data: unknown; error?: { code?: string; message?: string } | null; count?: number | null };
  insert?: (payload: unknown, state: MockQueryState) => { data: unknown; error?: { code?: string; message?: string } | null };
  update?: (payload: unknown, state: MockQueryState) => { data: unknown; error?: { code?: string; message?: string } | null };
  upsert?: (payload: unknown, state: MockQueryState) => { data: unknown; error?: { code?: string; message?: string } | null };
};

export interface MockQueryState {
  table: string;
  operation: 'select' | 'insert' | 'update' | 'upsert';
  filters: Array<{ op: string; column?: string; value: unknown }>;
  payload?: unknown;
  singleMode: 'many' | 'single' | 'maybeSingle';
}

export function createMockSupabaseClient(options: {
  tables?: Record<string, MockTableHandlers | Array<Record<string, unknown>>>;
  rpc?: (fnName: string, args: Record<string, unknown>) => { data: unknown; error?: { code?: string; message?: string } | null };
  onCall?: (record: { table: string; operation: string; payload?: unknown }) => void;
}): SupabaseClient {
  const client = {
    from(table: string) {
      const state: MockQueryState = {
        table,
        operation: 'select',
        filters: [],
        singleMode: 'many',
      };

      const execute = (): { data: unknown; error: { code?: string; message?: string } | null; count?: number | null } => {
        options.onCall?.({ table: state.table, operation: state.operation, payload: state.payload });
        const handlerOrRows = options.tables?.[table];

        if (Array.isArray(handlerOrRows)) {
          if (state.operation === 'select') {
            let rows = [...handlerOrRows];
            for (const f of state.filters) {
              if (f.op === 'eq' && f.column) {
                rows = rows.filter((r) => r[f.column!] === f.value);
              }
            }
            if (state.singleMode === 'maybeSingle') {
              return { data: rows[0] ?? null, error: null, count: rows.length };
            }
            if (state.singleMode === 'single') {
              return rows[0]
                ? { data: rows[0], error: null, count: rows.length }
                : { data: null, error: { code: 'PGRST116', message: 'Not found' }, count: 0 };
            }
            return { data: rows, error: null, count: rows.length };
          }
          if (state.operation === 'insert' || state.operation === 'update' || state.operation === 'upsert') {
            const out = Array.isArray(state.payload) ? state.payload[0] : state.payload;
            return { data: state.singleMode === 'many' ? [out] : out, error: null };
          }
        }

        if (handlerOrRows && !Array.isArray(handlerOrRows)) {
          if (state.operation === 'select' && handlerOrRows.select) {
            const res = handlerOrRows.select(state);
            return { data: res.data, error: res.error ?? null, count: res.count ?? null };
          }
          if (state.operation === 'insert' && handlerOrRows.insert) {
            const res = handlerOrRows.insert(state.payload, state);
            return { data: res.data, error: res.error ?? null };
          }
          if (state.operation === 'update' && handlerOrRows.update) {
            const res = handlerOrRows.update(state.payload, state);
            return { data: res.data, error: res.error ?? null };
          }
          if (state.operation === 'upsert' && handlerOrRows.upsert) {
            const res = handlerOrRows.upsert(state.payload, state);
            return { data: res.data, error: res.error ?? null };
          }
        }

        return {
          data: state.singleMode === 'many' ? [] : null,
          error: null,
          count: 0,
        };
      };

      const builder: Record<string, unknown> = {
        select(_columns?: string) {
          return builder;
        },
        insert(payload: unknown) {
          state.operation = 'insert';
          state.payload = payload;
          return builder;
        },
        update(payload: unknown) {
          state.operation = 'update';
          state.payload = payload;
          return builder;
        },
        upsert(payload: unknown) {
          state.operation = 'upsert';
          state.payload = payload;
          return builder;
        },
        eq(column: string, value: unknown) {
          state.filters.push({ op: 'eq', column, value });
          return builder;
        },
        neq(column: string, value: unknown) {
          state.filters.push({ op: 'neq', column, value });
          return builder;
        },
        gte(column: string, value: unknown) {
          state.filters.push({ op: 'gte', column, value });
          return builder;
        },
        lte(column: string, value: unknown) {
          state.filters.push({ op: 'lte', column, value });
          return builder;
        },
        in(column: string, value: unknown) {
          state.filters.push({ op: 'in', column, value });
          return builder;
        },
        or(expr: string) {
          state.filters.push({ op: 'or', value: expr });
          return builder;
        },
        order(_col: string) {
          return builder;
        },
        range(_from: number, _to: number) {
          return builder;
        },
        limit(_count: number) {
          return builder;
        },
        single() {
          state.singleMode = 'single';
          return Promise.resolve(execute());
        },
        maybeSingle() {
          state.singleMode = 'maybeSingle';
          return Promise.resolve(execute());
        },
        then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };

      return builder;
    },
    rpc(fnName: string, args: Record<string, unknown>) {
      if (options.rpc) {
        const res = options.rpc(fnName, args);
        return Promise.resolve({ data: res.data, error: res.error ?? null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };

  return client as unknown as SupabaseClient;
}

# Postgres API Optimisation

The three fixes that cure most slow list endpoints, with the SQL and a
testable Node implementation. Published as a public showcase on
22 December 2026; PostgreSQL has been my main database across backend roles
(Motive, Turing), and these are the patterns I reach for first.

## 1. Kill the N+1
Fetching a page of orders, then querying items per order, is 1 + N round
trips. Batch with `WHERE order_id = ANY($1)` (or one `LEFT JOIN` +
`json_agg`): always 2 queries, however big the page. A test counts queries
to prove it: naive = 51, batched = 2 for 50 orders.

## 2. Index for the query you actually run
- `idx_orders_user_created (user_id, created_at DESC, id DESC)` — matches
  the "my recent orders" WHERE + ORDER BY, so Postgres does an index scan
  with no separate sort.
- Partial index `WHERE status = 'pending'` — the admin queue only ever
  reads pending rows, so only index those.
- `idx_order_items_order` — joins and `ON DELETE CASCADE` need it.

## 3. Keyset pagination, not deep OFFSET
`LIMIT 20 OFFSET 10000` scans and discards 10,000 rows, and rows shift
under you as new orders arrive. A cursor on `(created_at, id)` seeks
straight to the last seen row via the composite index and walks every row
exactly once (tested).

Sort columns are allow-listed and every value is parameterised — user input
never becomes SQL.

## Run
```bash
node --test                          # no database needed; FakeDb counts queries
psql "$DATABASE_URL" -f sql/schema.sql    # optional: real Postgres 14+
psql "$DATABASE_URL" -f sql/queries.sql   # before/after patterns
```
Verify with `EXPLAIN (ANALYZE, BUFFERS)`: you want Index Scan, not
Seq Scan + Sort, and few rows removed by filter.

## Layout
| File | Purpose |
|---|---|
| `sql/schema.sql` | Tables + composite/partial/join indexes |
| `sql/queries.sql` | Before/after: N+1, OFFSET vs keyset, counts |
| `src/ordersService.js` | Naive vs batched listing, query counting |
| `src/pagination.js` | Cursor encode/decode, parameterised query builder |

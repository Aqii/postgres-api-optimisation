-- Before / after query patterns. Verify any of them with:
--   EXPLAIN (ANALYZE, BUFFERS) <query>;
-- Look for Index Scan (good) vs Seq Scan + Sort (the slow path), and rows
-- removed by filter (work the database did that you threw away).

-- 1) N+1: one query for orders, then one per order for items (1 + N round trips)
--    SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20;
--    -- then, in a loop: SELECT * FROM order_items WHERE order_id = $1;
--
--    After: one query, items aggregated in the database.
SELECT o.id, o.status, o.total_pence, o.created_at,
       COALESCE(json_agg(json_build_object('sku', i.sku, 'qty', i.qty))
                FILTER (WHERE i.id IS NOT NULL), '[]') AS items
FROM orders o
LEFT JOIN order_items i ON i.order_id = o.id
WHERE o.user_id = $1
GROUP BY o.id
ORDER BY o.created_at DESC, o.id DESC
LIMIT 20;

-- 2) Deep OFFSET pagination scans and discards every skipped row:
--    SELECT ... ORDER BY created_at DESC LIMIT 20 OFFSET 10000;  -- slow
--
--    After: keyset (cursor) pagination seeks straight to the last seen row
--    using idx_orders_user_created. Stable even while new orders arrive.
SELECT id, status, total_pence, created_at
FROM orders
WHERE user_id = $1
  AND (created_at, id) < ($2, $3)   -- cursor: last row of previous page
ORDER BY created_at DESC, id DESC
LIMIT 20;

-- 3) Counting for a badge does not need the rows:
--    SELECT count(*) FROM orders WHERE status = 'pending';
--    (served by the partial index idx_orders_pending_created)

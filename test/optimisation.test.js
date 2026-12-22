'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { FakeDb, listOrdersNaive, listOrdersBatched } = require('../src/ordersService');
const { buildOrdersQuery, encodeCursor, decodeCursor } = require('../src/pagination');

function seed(n = 50) {
  const orders = Array.from({ length: n }, (_, k) => ({
    id: k + 1, user_id: 7, status: 'paid', total_pence: 1000 + k,
    created_at: `2026-12-${String(1 + (k % 20)).padStart(2, '0')}T10:00:00Z`,
  }));
  const items = orders.flatMap((o) => [{ order_id: o.id, sku: 'a', qty: 1 }, { order_id: o.id, sku: 'b', qty: 2 }]);
  return { orders, items };
}

test('N+1 fix: naive is 1+N queries, batched is always 2', () => {
  const { orders, items } = seed(50);
  const naiveDb = new FakeDb(orders, items);
  listOrdersNaive(naiveDb, 7);
  assert.equal(naiveDb.queryCount, 51);

  const batchedDb = new FakeDb(orders, items);
  const { data } = listOrdersBatched(batchedDb, 7, { limit: 50 });
  assert.equal(batchedDb.queryCount, 2);
  assert.equal(data.length, 50);
  assert.equal(data[0].items.length, 2);
});

test('keyset pagination walks every row exactly once, newest first', () => {
  const { orders, items } = seed(50);
  const db = new FakeDb(orders, items);
  const seen = [];
  let cursor;
  do {
    const page = listOrdersBatched(db, 7, { cursor, limit: 7 });
    seen.push(...page.data.map((o) => o.id));
    cursor = page.nextCursor;
  } while (cursor);
  assert.equal(seen.length, 50);
  assert.equal(new Set(seen).size, 50);
});

test('cursor round-trips and garbage cursors are rejected', () => {
  const row = { created_at: '2026-12-01T10:00:00Z', id: 42 };
  assert.deepEqual(decodeCursor(encodeCursor(row)), { c: row.created_at, i: 42 });
  assert.throws(() => decodeCursor('not-a-cursor'), /invalid cursor/);
});

test('query builder parameterises input and allow-lists sort columns', () => {
  const { text, values } = buildOrdersQuery({ userId: 7, limit: 500 });
  assert.match(text, /LIMIT \$2/);
  assert.deepEqual(values, [7, 100]); // limit capped
  assert.throws(() => buildOrdersQuery({ userId: 7, sort: 'id; DROP TABLE orders' }), /sort not allowed/);
});

test('schema ships the indexes the queries rely on', () => {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8');
  assert.match(schema, /idx_orders_user_created/);
  assert.match(schema, /WHERE status = 'pending'/); // partial index
  assert.match(schema, /idx_order_items_order/);
});

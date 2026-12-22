'use strict';
const { encodeCursor, decodeCursor } = require('./pagination');

/**
 * In-memory stand-in for the database that counts "queries", so tests can
 * prove the N+1 fix: naive = 1 + N queries, batched = 2, regardless of N.
 * In production these map to the SQL in sql/queries.sql via pg.
 */
class FakeDb {
  constructor(orders, items) {
    this.orders = orders;
    this.items = items;
    this.queryCount = 0;
  }
  ordersForUser(userId) {
    this.queryCount += 1;
    return this.orders.filter((o) => o.user_id === userId);
  }
  itemsForOrder(orderId) {
    this.queryCount += 1;
    return this.items.filter((i) => i.order_id === orderId);
  }
  itemsForOrders(orderIds) {
    this.queryCount += 1; // WHERE order_id = ANY($1)
    const wanted = new Set(orderIds);
    return this.items.filter((i) => wanted.has(i.order_id));
  }
}

function listOrdersNaive(db, userId) {
  return db.ordersForUser(userId).map((o) => ({ ...o, items: db.itemsForOrder(o.id) }));
}

function listOrdersBatched(db, userId, { cursor, limit = 20 } = {}) {
  let rows = db.ordersForUser(userId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id);
  if (cursor) {
    const { c, i } = decodeCursor(cursor);
    rows = rows.filter((o) => o.created_at < c || (o.created_at === c && o.id < i));
  }
  const page = rows.slice(0, limit);
  const items = db.itemsForOrders(page.map((o) => o.id));
  const byOrder = new Map(page.map((o) => [o.id, []]));
  for (const item of items) byOrder.get(item.order_id).push(item);
  return {
    data: page.map((o) => ({ ...o, items: byOrder.get(o.id) })),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]) : null,
  };
}

module.exports = { FakeDb, listOrdersNaive, listOrdersBatched };

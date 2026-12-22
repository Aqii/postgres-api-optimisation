'use strict';
/**
 * Keyset (cursor) pagination helpers.
 * OFFSET gets slower the deeper you page and can skip/repeat rows when new
 * data arrives; a cursor on (created_at, id) seeks via the composite index.
 */
const SORTABLE = new Set(['created_at', 'total_pence']); // allow-list, never raw input

function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ c: row.created_at, i: row.id })).toString('base64url');
}

function decodeCursor(cursor) {
  try {
    const parsed = JSON.parse(Buffer.from(String(cursor), 'base64url').toString('utf8'));
    if (typeof parsed.c !== 'string' || !Number.isInteger(parsed.i)) throw new Error('bad cursor');
    return parsed;
  } catch {
    throw new TypeError('invalid cursor');
  }
}

/** Build a parameterised query; user input only ever lands in `values`. */
function buildOrdersQuery({ userId, cursor, limit = 20, sort = 'created_at' }) {
  if (!SORTABLE.has(sort)) throw new TypeError(`sort not allowed: ${sort}`);
  const capped = Math.min(Math.max(1, limit), 100);
  const values = [userId];
  let where = 'user_id = $1';
  if (cursor) {
    const { c, i } = decodeCursor(cursor);
    values.push(c, i);
    where += ` AND (created_at, id) < ($2, $3)`;
  }
  values.push(capped);
  const text = `SELECT id, status, total_pence, created_at FROM orders
                WHERE ${where} ORDER BY ${sort} DESC, id DESC LIMIT $${values.length}`;
  return { text, values };
}

module.exports = { encodeCursor, decodeCursor, buildOrdersQuery, SORTABLE };

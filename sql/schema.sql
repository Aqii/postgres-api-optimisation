-- Schema for the orders API. Run against Postgres 14+:
--   psql "$DATABASE_URL" -f sql/schema.sql
CREATE TABLE IF NOT EXISTS users (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id      BIGINT NOT NULL REFERENCES users (id),
    status       TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'shipped', 'cancelled')),
    total_pence  INTEGER NOT NULL CHECK (total_pence >= 0),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id    BIGINT NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    sku         TEXT NOT NULL,
    qty         INTEGER NOT NULL CHECK (qty > 0),
    price_pence INTEGER NOT NULL CHECK (price_pence >= 0)
);

-- "My recent orders" list: filter by user, newest first.
-- Composite index matches WHERE + ORDER BY, so no sort step and no seq scan.
CREATE INDEX IF NOT EXISTS idx_orders_user_created
    ON orders (user_id, created_at DESC, id DESC);

-- Admin queue: only pending orders matter, so index just those rows.
CREATE INDEX IF NOT EXISTS idx_orders_pending_created
    ON orders (created_at)
    WHERE status = 'pending';

-- Joining items to a page of orders (and ON DELETE CASCADE) needs this.
CREATE INDEX IF NOT EXISTS idx_order_items_order
    ON order_items (order_id);

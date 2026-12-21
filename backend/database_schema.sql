-- JECRC Hostel Exchange — SQLite Database Schema
-- Clean, readable relational schema with strict constraints and foreign keys.
-- Note: Passwords and OTP codes are ALWAYS stored hashed (never plain text).

PRAGMA foreign_keys = ON;

-- 1. Registered students (email is PRIVATE and never sent to other users)
CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT    NOT NULL UNIQUE,
    password_hash   TEXT    NOT NULL,          -- scrypt$salt$derived_hex
    hostel          TEXT    NOT NULL CHECK (hostel IN ('BH-1', 'BH-2', 'BH-3', 'GIRLS HOSTEL')),
    is_verified     INTEGER NOT NULL DEFAULT 0, -- 1 after @jecrcu.edu.in OTP verified
    is_active       INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    last_seen_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- 2. One-Time Passwords (6-digit codes, stored as SHA-256 hash with expiry)
CREATE TABLE IF NOT EXISTS otp_codes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT    NOT NULL,
    purpose         TEXT    NOT NULL CHECK (purpose IN ('signup', 'login', 'reset')),
    code_hash       TEXT    NOT NULL,
    attempts        INTEGER NOT NULL DEFAULT 0, -- max 5 guesses per OTP
    expires_at      TEXT    NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- 3. Secure random server-side sessions (HttpOnly cookie holds the raw token; DB holds SHA-256 hash)
CREATE TABLE IF NOT EXISTS sessions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    token_hash      TEXT    NOT NULL UNIQUE,
    expires_at      TEXT    NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. Anonymous product listings across 5 categories
CREATE TABLE IF NOT EXISTS products (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    seller_id       INTEGER NOT NULL,
    category        TEXT    NOT NULL CHECK (category IN ('tools', 'food', 'clothes', 'books', 'skincare')),
    title           TEXT    NOT NULL,
    price           REAL    NOT NULL DEFAULT 0 CHECK (price >= 0),
    exchange_type   TEXT    NOT NULL DEFAULT 'sell' CHECK (exchange_type IN ('sell', 'swap', 'free')),
    condition       TEXT    NOT NULL DEFAULT 'Good',
    description     TEXT    NOT NULL DEFAULT '',
    image_data      TEXT    NOT NULL,           -- relative path (/images/...) or compressed data URL
    is_sold         INTEGER NOT NULL DEFAULT 0,
    is_deleted      INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. Private 1-to-1 chat threads (unique per product + buyer)
CREATE TABLE IF NOT EXISTS chats (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id      INTEGER NOT NULL,
    buyer_id        INTEGER NOT NULL,
    seller_id       INTEGER NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (product_id, buyer_id),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY (buyer_id)   REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (seller_id)  REFERENCES users(id) ON DELETE CASCADE
);

-- 6. Private messages (accessible ONLY to chat.buyer_id or chat.seller_id)
CREATE TABLE IF NOT EXISTS messages (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id         INTEGER NOT NULL,
    sender_id       INTEGER NOT NULL,
    body            TEXT    NOT NULL,
    is_read         INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (chat_id)   REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. Safety reports (for flagging inappropriate listings or chats)
CREATE TABLE IF NOT EXISTS reports (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id     INTEGER NOT NULL,
    product_id      INTEGER,
    chat_id         INTEGER,
    reason          TEXT    NOT NULL,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Helpful indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_otp_email ON otp_codes(email, purpose, used);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category, is_deleted, is_sold);
CREATE INDEX IF NOT EXISTS idx_chats_participants ON chats(buyer_id, seller_id);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at);


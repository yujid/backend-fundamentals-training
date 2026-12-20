CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'active'))
) STRICT;

CREATE TABLE IF NOT EXISTS registration_challenges (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
    method TEXT NOT NULL CHECK (method IN ('otp', 'magic_link')),
    secret_hash BLOB NOT NULL CHECK (length(secret_hash) = 32),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    last_sent_at INTEGER NOT NULL,
    consumed_at INTEGER
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS registration_magic_link_hash
    ON registration_challenges(secret_hash) WHERE method = 'magic_link';

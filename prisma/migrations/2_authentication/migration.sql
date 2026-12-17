PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;
CREATE TABLE new_users (
    id TEXT NOT NULL PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'blocked', 'deleting', 'deleted'))
) STRICT;
INSERT INTO new_users (id, email, password_hash, status)
    SELECT id, email, password_hash, status FROM users;
DROP TABLE users;
ALTER TABLE new_users RENAME TO users;
CREATE UNIQUE INDEX users_email_key ON users(email);

CREATE TABLE login_challenges (
    id TEXT NOT NULL PRIMARY KEY,
    user_id TEXT NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('otp', 'magic_link')),
    secret_hash BLOB NOT NULL CHECK (typeof(secret_hash) = 'blob' AND length(secret_hash) = 32),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    last_sent_at BIGINT NOT NULL CHECK (typeof(last_sent_at) = 'integer'),
    consumed_reason TEXT CHECK (consumed_reason IN ('confirmed', 'replaced', 'attempts_exhausted', 'user_inactive')),
    CONSTRAINT login_challenges_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX login_challenges_user_id_idx ON login_challenges(user_id);
CREATE UNIQUE INDEX login_challenges_pending_user_key ON login_challenges(user_id) WHERE consumed_reason IS NULL;
COMMIT;
PRAGMA foreign_keys = ON;

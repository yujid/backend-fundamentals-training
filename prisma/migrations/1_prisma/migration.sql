PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE new_users (
    id TEXT NOT NULL PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'active'))
) STRICT;

CREATE TABLE new_registration_challenges (
    id TEXT NOT NULL PRIMARY KEY CHECK (typeof(id) = 'text'),
    user_id TEXT NOT NULL CHECK (typeof(user_id) = 'text'),
    method TEXT NOT NULL CHECK (method IN ('otp', 'magic_link')),
    secret_hash BLOB NOT NULL CHECK (typeof(secret_hash) = 'blob' AND length(secret_hash) = 32),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (typeof(attempts) = 'integer' AND attempts BETWEEN 0 AND 5),
    last_sent_at BIGINT NOT NULL CHECK (typeof(last_sent_at) = 'integer'),
    consumed_at BIGINT CHECK (consumed_at IS NULL OR typeof(consumed_at) = 'integer'),
    CONSTRAINT registration_challenges_user_id_fkey
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE NO ACTION ON UPDATE NO ACTION
);

INSERT INTO new_users (id, email, password_hash, status)
    SELECT id, email, password_hash, status FROM users;
INSERT INTO new_registration_challenges (id, user_id, method, secret_hash, attempts, last_sent_at, consumed_at)
    SELECT id, user_id, method, secret_hash, attempts, last_sent_at, consumed_at FROM registration_challenges;

DROP TABLE registration_challenges;
DROP TABLE users;
ALTER TABLE new_users RENAME TO users;
ALTER TABLE new_registration_challenges RENAME TO registration_challenges;

CREATE UNIQUE INDEX users_email_key ON users(email);
CREATE UNIQUE INDEX registration_challenges_user_id_key ON registration_challenges(user_id);
CREATE UNIQUE INDEX registration_magic_link_hash
    ON registration_challenges(secret_hash) WHERE method = 'magic_link';

COMMIT;
PRAGMA foreign_keys = ON;

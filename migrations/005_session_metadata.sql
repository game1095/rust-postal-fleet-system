-- Add opaque public session_key (for admin session revocation without exposing raw session tokens)
-- plus client IP and User-Agent metadata for governance auditing.

ALTER TABLE sessions
    ADD COLUMN IF NOT EXISTS session_key UUID NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN IF NOT EXISTS client_ip VARCHAR(64) NULL,
    ADD COLUMN IF NOT EXISTS user_agent VARCHAR(255) NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_session_key ON sessions (session_key);


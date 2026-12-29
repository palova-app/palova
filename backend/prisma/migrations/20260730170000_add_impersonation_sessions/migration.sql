-- Diagnostic club / impersonation superadmin (spec 2026-07-30). Additif uniquement.
CREATE TABLE IF NOT EXISTS "impersonation_sessions" (
  "id" TEXT NOT NULL,
  "super_admin_id" TEXT NOT NULL,
  "target_user_id" TEXT NOT NULL,
  "club_id" TEXT NOT NULL,
  "reason" TEXT,
  "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "ended_at" TIMESTAMP(3),
  CONSTRAINT "impersonation_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "impersonation_sessions_super_admin_id_fkey" FOREIGN KEY ("super_admin_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "impersonation_sessions_target_user_id_fkey" FOREIGN KEY ("target_user_id")
    REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "impersonation_sessions_club_id_fkey" FOREIGN KEY ("club_id")
    REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "impersonation_sessions_super_admin_id_idx" ON "impersonation_sessions"("super_admin_id");
CREATE INDEX IF NOT EXISTS "impersonation_sessions_target_user_id_idx" ON "impersonation_sessions"("target_user_id");
CREATE INDEX IF NOT EXISTS "impersonation_sessions_club_id_idx" ON "impersonation_sessions"("club_id");

CREATE TABLE IF NOT EXISTS "impersonation_actions" (
  "id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "status_code" INTEGER NOT NULL,
  "body_summary" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "impersonation_actions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "impersonation_actions_session_id_fkey" FOREIGN KEY ("session_id")
    REFERENCES "impersonation_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "impersonation_actions_session_id_idx" ON "impersonation_actions"("session_id");

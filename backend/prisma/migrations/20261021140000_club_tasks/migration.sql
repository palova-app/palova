CREATE TYPE "ClubTaskStatus" AS ENUM ('TODO', 'DOING', 'DONE', 'DEFERRED');

CREATE TABLE "club_tasks" (
    "id" TEXT NOT NULL,
    "club_id" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "note" VARCHAR(4000) NOT NULL DEFAULT '',
    "status" "ClubTaskStatus" NOT NULL DEFAULT 'TODO',
    "assignee_id" TEXT,
    "due_date" DATE,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    CONSTRAINT "club_tasks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "club_tasks_club_id_status_due_date_created_at_idx" ON "club_tasks"("club_id", "status", "due_date", "created_at");
CREATE INDEX "club_tasks_club_id_assignee_id_idx" ON "club_tasks"("club_id", "assignee_id");

ALTER TABLE "club_tasks" ADD CONSTRAINT "club_tasks_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "club_tasks" ADD CONSTRAINT "club_tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "club_tasks" ADD CONSTRAINT "club_tasks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "club_tasks" ADD CONSTRAINT "club_tasks_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

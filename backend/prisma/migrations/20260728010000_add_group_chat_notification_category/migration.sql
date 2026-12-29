DO $$ BEGIN
  ALTER TYPE "NotificationCategory" ADD VALUE IF NOT EXISTS 'GROUP_CHAT';
EXCEPTION WHEN duplicate_object THEN null; END $$;

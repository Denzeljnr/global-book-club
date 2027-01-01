-- Only adds: the version already running is unaffected.
-- An imported book stays a draft until the admin activates it.
ALTER TABLE app."Book" ADD COLUMN "isDraft" BOOLEAN NOT NULL DEFAULT false;

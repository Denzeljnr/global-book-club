-- Only adds: the version already running is unaffected.
ALTER TABLE app."Book" ADD COLUMN "coverColour" TEXT;

-- For searching without minding capitals or accents. Splitting letters from their accents (NFD)
-- and dropping the accents needs no extension.
CREATE FUNCTION app.fold(value text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT translate(lower(regexp_replace(normalize(value, NFD), U&'[\0300-\036F]', '', 'g')), 'øØłŁđĐ', 'oollddd') $$;

CREATE INDEX "User_name_search_idx" ON app."User"(app.fold("name"), "id");
CREATE INDEX "User_newest_idx" ON app."User"("createdAt", "id");
CREATE INDEX "Book_title_search_idx" ON app."Book"(app.fold("title"), "id");
CREATE INDEX "Group_newest_idx" ON app."Group"("createdAt", "id");
CREATE INDEX "Club_status_idx" ON app."Club"("status", "createdAt");
CREATE INDEX "AuditLog_action_idx" ON app."AuditLog"("action", "createdAt");
CREATE INDEX "AuditLog_adminId_idx" ON app."AuditLog"("adminId");

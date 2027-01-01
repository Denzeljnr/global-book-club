-- App tables live outside "public", so Supabase's Data API cannot see them.
CREATE SCHEMA IF NOT EXISTS app;

DROP TABLE "UploadPart";
DELETE FROM "Upload";
ALTER TABLE "Upload" ADD COLUMN "bytes" BYTEA;
ALTER TABLE "BookFile" ADD COLUMN "storagePath" TEXT, ALTER COLUMN "bytes" DROP NOT NULL;
ALTER TABLE "BookFile" ADD CONSTRAINT "BookFile_has_content" CHECK ("bytes" IS NOT NULL OR "storagePath" IS NOT NULL);

ALTER TYPE public."Role" SET SCHEMA app;
ALTER TYPE public."ReadingFrequency" SET SCHEMA app;
ALTER TYPE public."BookFormat" SET SCHEMA app;
ALTER TYPE public."RightsBasis" SET SCHEMA app;
ALTER TYPE public."FileType" SET SCHEMA app;
ALTER TYPE public."CycleStatus" SET SCHEMA app;
ALTER TYPE public."ReportStatus" SET SCHEMA app;

ALTER TABLE public."User" SET SCHEMA app;
ALTER TABLE public."Preference" SET SCHEMA app;
ALTER TABLE public."Genre" SET SCHEMA app;
ALTER TABLE public."Book" SET SCHEMA app;
ALTER TABLE public."BookFile" SET SCHEMA app;
ALTER TABLE public."BookCover" SET SCHEMA app;
ALTER TABLE public."BookChapter" SET SCHEMA app;
ALTER TABLE public."Upload" SET SCHEMA app;
ALTER TABLE public."Cycle" SET SCHEMA app;
ALTER TABLE public."Group" SET SCHEMA app;
ALTER TABLE public."Assignment" SET SCHEMA app;
ALTER TABLE public."Message" SET SCHEMA app;
ALTER TABLE public."GroupReadState" SET SCHEMA app;
ALTER TABLE public."MessageReport" SET SCHEMA app;
ALTER TABLE public."ReadingProgress" SET SCHEMA app;
ALTER TABLE public."Rating" SET SCHEMA app;
ALTER TABLE public."PasswordResetToken" SET SCHEMA app;
ALTER TABLE public."AppSetting" SET SCHEMA app;
ALTER TABLE public."AuditLog" SET SCHEMA app;
ALTER TABLE public."RateLimit" SET SCHEMA app;
ALTER TABLE public."_GenreToPreference" SET SCHEMA app;

-- Row level security with no policies on every table, including the migration history.
DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('app', 'public') LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', item.schemaname, item.tablename);
  END LOOP;
END $$;

-- Take every privilege from Supabase's API roles. They do not exist on plain PostgreSQL.
DO $$
DECLARE api_role text; s text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      FOREACH s IN ARRAY ARRAY['app', 'public'] LOOP
        EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM %I', s, api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON TABLES FROM %I', s, api_role);
        EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I REVOKE ALL ON SEQUENCES FROM %I', s, api_role);
      END LOOP;
      EXECUTE format('REVOKE ALL ON SCHEMA app FROM %I', api_role);
    END IF;
  END LOOP;
END $$;

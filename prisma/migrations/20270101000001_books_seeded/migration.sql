-- Starter books are added once, so a redeploy never brings back one the admin deleted.
ALTER TABLE "AppSetting" ADD COLUMN "booksSeededAt" TIMESTAMP(3);

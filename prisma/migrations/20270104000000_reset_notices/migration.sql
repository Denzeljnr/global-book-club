-- Only adds: the version already running is unaffected.
ALTER TABLE app."AuditLog" ADD COLUMN "reason" TEXT;

CREATE TABLE app."AdminResetNotice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dismissedAt" TIMESTAMP(3),
    CONSTRAINT "AdminResetNotice_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminResetNotice_userId_idx" ON app."AdminResetNotice"("userId");
ALTER TABLE app."AdminResetNotice" ADD CONSTRAINT "AdminResetNotice_userId_fkey" FOREIGN KEY ("userId")
  REFERENCES app."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."AdminResetNotice" ENABLE ROW LEVEL SECURITY;

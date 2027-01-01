-- Private clubs. Adds tables and columns only; the code already deployed keeps working meanwhile.
CREATE TYPE app."ClubStatus" AS ENUM ('pending', 'active', 'paused', 'closed', 'rejected');
CREATE TYPE app."ClubMemberStatus" AS ENUM ('active', 'left', 'removed');
CREATE TYPE app."BookReportStatus" AS ENUM ('open', 'dismissed', 'upheld');

CREATE TABLE app."Club" (
    "id" TEXT NOT NULL,
    "hostId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "emblem" TEXT NOT NULL,
    "status" app."ClubStatus" NOT NULL DEFAULT 'pending',
    "reason" TEXT,
    "inviteCode" TEXT,
    "realtimeEpoch" INTEGER NOT NULL DEFAULT 0,
    "autoApproved" BOOLEAN NOT NULL DEFAULT false,
    "approvedAt" TIMESTAMP(3),
    "strikeAt" TIMESTAMP(3),
    "memberLimit" INTEGER,
    "bookLimit" INTEGER,
    "storageLimitMb" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Club_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Club_inviteCode_key" ON app."Club"("inviteCode");
CREATE INDEX "Club_hostId_idx" ON app."Club"("hostId");
-- One hosted club per person.
CREATE UNIQUE INDEX "Club_one_per_host" ON app."Club"("hostId") WHERE "status" IN ('pending', 'active', 'paused');
ALTER TABLE app."Club" ADD CONSTRAINT "Club_hostId_fkey" FOREIGN KEY ("hostId")
  REFERENCES app."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE app."ClubMember" (
    "clubId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" app."ClubMemberStatus" NOT NULL DEFAULT 'active',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClubMember_pkey" PRIMARY KEY ("clubId", "userId")
);
CREATE INDEX "ClubMember_userId_idx" ON app."ClubMember"("userId");
ALTER TABLE app."ClubMember" ADD CONSTRAINT "ClubMember_clubId_fkey" FOREIGN KEY ("clubId")
  REFERENCES app."Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."ClubMember" ADD CONSTRAINT "ClubMember_userId_fkey" FOREIGN KEY ("userId")
  REFERENCES app."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE app."HostWarning" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HostWarning_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "HostWarning_clubId_idx" ON app."HostWarning"("clubId");
ALTER TABLE app."HostWarning" ADD CONSTRAINT "HostWarning_clubId_fkey" FOREIGN KEY ("clubId")
  REFERENCES app."Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE app."BookReport" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" app."BookReportStatus" NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BookReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BookReport_bookId_reporterId_key" ON app."BookReport"("bookId", "reporterId");
CREATE INDEX "BookReport_status_idx" ON app."BookReport"("status", "createdAt");
ALTER TABLE app."BookReport" ADD CONSTRAINT "BookReport_bookId_fkey" FOREIGN KEY ("bookId")
  REFERENCES app."Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."BookReport" ADD CONSTRAINT "BookReport_reporterId_fkey" FOREIGN KEY ("reporterId")
  REFERENCES app."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Files the owner has removed for breaking the rules, so the same file cannot come back.
CREATE TABLE app."BlockedFile" (
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BlockedFile_pkey" PRIMARY KEY ("sha256")
);

ALTER TABLE app."Club" ENABLE ROW LEVEL SECURITY;
ALTER TABLE app."ClubMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE app."HostWarning" ENABLE ROW LEVEL SECURITY;
ALTER TABLE app."BookReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE app."BlockedFile" ENABLE ROW LEVEL SECURITY;

ALTER TABLE app."User" ADD COLUMN "inGeneralClub" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE app."AppSetting" ADD COLUMN "autoApproveClubs" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app."BookFile" ADD COLUMN "sha256" TEXT;

ALTER TABLE app."Book" ADD COLUMN "clubId" TEXT;
ALTER TABLE app."Book" ADD COLUMN "uploadedById" TEXT;
ALTER TABLE app."Book" ADD COLUMN "rightsConfirmedAt" TIMESTAMP(3);
ALTER TABLE app."Book" ADD COLUMN "hiddenAt" TIMESTAMP(3);
ALTER TABLE app."Book" ADD COLUMN "removedAt" TIMESTAMP(3);
CREATE INDEX "Book_clubId_idx" ON app."Book"("clubId");
ALTER TABLE app."Book" ADD CONSTRAINT "Book_clubId_fkey" FOREIGN KEY ("clubId")
  REFERENCES app."Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."Book" ADD CONSTRAINT "Book_uploadedById_fkey" FOREIGN KEY ("uploadedById")
  REFERENCES app."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE app."Cycle" ADD COLUMN "clubId" TEXT;
CREATE INDEX "Cycle_clubId_idx" ON app."Cycle"("clubId");
ALTER TABLE app."Cycle" ADD CONSTRAINT "Cycle_clubId_fkey" FOREIGN KEY ("clubId")
  REFERENCES app."Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- "One active read" becomes one per club, with the general club still limited to one.
-- The new rules are created before the old one is dropped, so there is never a gap.
CREATE UNIQUE INDEX "Cycle_one_active_general" ON app."Cycle" ((true)) WHERE "status" = 'active' AND "clubId" IS NULL;
CREATE UNIQUE INDEX "Cycle_one_active_per_club" ON app."Cycle" ("clubId") WHERE "status" = 'active' AND "clubId" IS NOT NULL;
DROP INDEX app."Cycle_one_active";

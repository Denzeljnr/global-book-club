-- Additive only: the previous release ignores all of this.
ALTER TABLE app."Message" ADD COLUMN "replyToId" TEXT;
CREATE INDEX "Message_replyToId_idx" ON app."Message"("replyToId");
-- Deferred so that a restore can load replies and originals in any order.
ALTER TABLE app."Message" ADD CONSTRAINT "Message_replyToId_fkey" FOREIGN KEY ("replyToId")
  REFERENCES app."Message"("id") ON DELETE SET NULL ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE app."MessageMention" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    CONSTRAINT "MessageMention_pkey" PRIMARY KEY ("messageId", "userId")
);
CREATE INDEX "MessageMention_userId_idx" ON app."MessageMention"("userId");
ALTER TABLE app."MessageMention" ADD CONSTRAINT "MessageMention_messageId_fkey" FOREIGN KEY ("messageId")
  REFERENCES app."Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."MessageMention" ADD CONSTRAINT "MessageMention_userId_fkey" FOREIGN KEY ("userId")
  REFERENCES app."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."MessageMention" ENABLE ROW LEVEL SECURITY;

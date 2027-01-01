-- Additive only.
CREATE TABLE app."MessageQuote" (
    "messageId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "chapter" INTEGER,
    "chapterTitle" TEXT,
    "page" INTEGER,
    "start" INTEGER NOT NULL,
    "length" INTEGER NOT NULL,
    "fraction" DOUBLE PRECISION NOT NULL,
    "missing" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "MessageQuote_pkey" PRIMARY KEY ("messageId")
);
CREATE INDEX "MessageQuote_bookId_idx" ON app."MessageQuote"("bookId");
ALTER TABLE app."MessageQuote" ADD CONSTRAINT "MessageQuote_messageId_fkey" FOREIGN KEY ("messageId")
  REFERENCES app."Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."MessageQuote" ADD CONSTRAINT "MessageQuote_bookId_fkey" FOREIGN KEY ("bookId")
  REFERENCES app."Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE app."MessageQuote" ENABLE ROW LEVEL SECURITY;

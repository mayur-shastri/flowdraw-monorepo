BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE "DiagramFavourite" (
    "userId" TEXT NOT NULL,
    "diagramId" TEXT NOT NULL,
    CONSTRAINT "DiagramFavourite_pkey" PRIMARY KEY ("userId", "diagramId"),
    CONSTRAINT "DiagramFavourite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DiagramFavourite_diagramId_fkey" FOREIGN KEY ("diagramId") REFERENCES "Diagram"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "DiagramFavourite_diagramId_idx" ON "DiagramFavourite"("diagramId");
ALTER TABLE "CollabInvitation" ADD COLUMN "readAt" TIMESTAMP(3);
CREATE INDEX "CollabInvitation_userId_readAt_idx" ON "CollabInvitation"("userId", "readAt");
CREATE INDEX "CollabInvitation_diagramId_idx" ON "CollabInvitation"("diagramId");

COMMIT;

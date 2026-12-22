BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

ALTER TABLE "Diagram" ADD COLUMN "savedGeneration" TEXT;
ALTER TABLE "Diagram" ADD COLUMN "savedRevision" INTEGER;
ALTER TABLE "Diagram" ADD COLUMN "savedToken" TEXT;
ALTER TABLE "Diagram" ADD COLUMN "savedAt" TIMESTAMP(3);
ALTER TABLE "Diagram" ADD COLUMN "savedBy" TEXT;

COMMIT;

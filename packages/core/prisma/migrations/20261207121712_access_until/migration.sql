-- AlterTable
ALTER TABLE "invite" ADD COLUMN     "access_until" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "access_until" TIMESTAMPTZ(3);

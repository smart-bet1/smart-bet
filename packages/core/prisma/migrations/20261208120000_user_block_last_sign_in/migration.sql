-- AlterTable
ALTER TABLE "user" ADD COLUMN     "blocked_at" TIMESTAMPTZ(3),
ADD COLUMN     "last_sign_in_at" TIMESTAMPTZ(3);

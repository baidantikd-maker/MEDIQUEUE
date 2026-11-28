-- CreateEnum
CREATE TYPE "PracticeType" AS ENUM ('HOSPITAL', 'PRIVATE_CLINIC', 'BOTH');

-- AlterTable
ALTER TABLE "Clinic" ADD COLUMN     "city" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Doctor" ADD COLUMN     "practiceType" "PracticeType" NOT NULL DEFAULT 'PRIVATE_CLINIC',
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedById" TEXT;

-- AddForeignKey
ALTER TABLE "Doctor" ADD CONSTRAINT "Doctor_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

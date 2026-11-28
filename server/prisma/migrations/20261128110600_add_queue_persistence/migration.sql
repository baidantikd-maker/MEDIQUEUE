-- AlterTable
ALTER TABLE "Token" ADD COLUMN     "queueId" TEXT,
ADD COLUMN     "walkInPhone" TEXT;

-- CreateTable
CREATE TABLE "Queue" (
    "id" TEXT NOT NULL,
    "doctorId" TEXT NOT NULL,
    "clinicId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "QueueStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "pausedReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Queue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Queue_clinicId_date_idx" ON "Queue"("clinicId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Queue_doctorId_date_key" ON "Queue"("doctorId", "date");

-- CreateIndex
CREATE INDEX "Token_queueId_status_idx" ON "Token"("queueId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Token_queueId_type_number_key" ON "Token"("queueId", "type", "number");

-- AddForeignKey
ALTER TABLE "Queue" ADD CONSTRAINT "Queue_doctorId_fkey" FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Queue" ADD CONSTRAINT "Queue_clinicId_fkey" FOREIGN KEY ("clinicId") REFERENCES "Clinic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Token" ADD CONSTRAINT "Token_queueId_fkey" FOREIGN KEY ("queueId") REFERENCES "Queue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

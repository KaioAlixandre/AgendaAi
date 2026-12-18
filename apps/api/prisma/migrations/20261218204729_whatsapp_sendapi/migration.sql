-- AlterTable
ALTER TABLE `notification` ADD COLUMN `nextAttemptAt` DATETIME(3) NULL,
    ADD COLUMN `providerMessageId` VARCHAR(191) NULL,
    ADD COLUMN `providerStatus` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `passwordreset` ADD COLUMN `attempts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

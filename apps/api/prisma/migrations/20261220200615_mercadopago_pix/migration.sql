-- AlterTable
ALTER TABLE `shop` ADD COLUMN `mpAccessToken` TEXT NULL,
    ADD COLUMN `mpNickname` VARCHAR(191) NULL,
    ADD COLUMN `mpUserId` VARCHAR(191) NULL;

-- CreateTable
CREATE TABLE `PixCharge` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shopId` INTEGER NOT NULL,
    `queueEntryId` INTEGER NOT NULL,
    `staffId` INTEGER NOT NULL,
    `amountCents` INTEGER NOT NULL,
    `discountCents` INTEGER NOT NULL DEFAULT 0,
    `otherPayments` JSON NULL,
    `mpPaymentId` VARCHAR(191) NULL,
    `qrCode` TEXT NOT NULL,
    `qrBase64` MEDIUMTEXT NULL,
    `ticketUrl` TEXT NULL,
    `status` ENUM('pending', 'paid', 'cancelled', 'expired') NOT NULL DEFAULT 'pending',
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `paidAt` DATETIME(3) NULL,

    UNIQUE INDEX `PixCharge_mpPaymentId_key`(`mpPaymentId`),
    INDEX `PixCharge_queueEntryId_status_idx`(`queueEntryId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `PixCharge` ADD CONSTRAINT `PixCharge_shopId_fkey` FOREIGN KEY (`shopId`) REFERENCES `Shop`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `PixCharge` ADD CONSTRAINT `PixCharge_queueEntryId_fkey` FOREIGN KEY (`queueEntryId`) REFERENCES `QueueEntry`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

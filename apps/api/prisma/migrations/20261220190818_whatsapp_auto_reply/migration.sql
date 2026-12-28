-- AlterTable
ALTER TABLE `messagetemplate` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed') NOT NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed') NOT NULL;

-- AlterTable
ALTER TABLE `shop` ADD COLUMN `queueOpenChangedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `AutoReply` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `shopId` INTEGER NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `lastOpen` BOOLEAN NOT NULL,
    `lastRepliedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `AutoReply_shopId_phone_key`(`shopId`, `phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AutoReply` ADD CONSTRAINT `AutoReply_shopId_fkey` FOREIGN KEY (`shopId`) REFERENCES `Shop`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

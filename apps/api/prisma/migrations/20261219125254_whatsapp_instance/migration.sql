-- AlterTable
ALTER TABLE `shop` ADD COLUMN `sendapiWebhookSecret` TEXT NULL,
    ADD COLUMN `whatsappPhone` VARCHAR(191) NULL,
    ADD COLUMN `whatsappStatus` VARCHAR(191) NULL;

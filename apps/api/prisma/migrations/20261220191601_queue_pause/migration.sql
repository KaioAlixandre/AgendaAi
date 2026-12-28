-- AlterTable
ALTER TABLE `messagetemplate` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed', 'welcome_paused') NOT NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed', 'welcome_paused') NOT NULL;

-- AlterTable
ALTER TABLE `shop` ADD COLUMN `pauseReason` VARCHAR(120) NULL,
    ADD COLUMN `pausedAt` DATETIME(3) NULL;

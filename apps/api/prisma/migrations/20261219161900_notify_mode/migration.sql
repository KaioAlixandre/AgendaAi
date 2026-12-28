-- AlterTable
ALTER TABLE `shop` ADD COLUMN `notifyMode` ENUM('positions', 'minutes') NOT NULL DEFAULT 'minutes';

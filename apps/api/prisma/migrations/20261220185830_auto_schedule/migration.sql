-- AlterTable
ALTER TABLE `Shop` ADD COLUMN `autoAppliedOpen` BOOLEAN NULL,
    ADD COLUMN `autoSchedule` BOOLEAN NOT NULL DEFAULT true;

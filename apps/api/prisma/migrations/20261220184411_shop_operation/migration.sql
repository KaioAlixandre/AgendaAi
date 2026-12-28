-- AlterTable
ALTER TABLE `Shop` ADD COLUMN `acceptedPayments` JSON NULL,
    ADD COLUMN `addressCity` VARCHAR(191) NULL,
    ADD COLUMN `addressComplement` VARCHAR(191) NULL,
    ADD COLUMN `addressDistrict` VARCHAR(191) NULL,
    ADD COLUMN `addressNumber` VARCHAR(20) NULL,
    ADD COLUMN `addressReference` VARCHAR(191) NULL,
    ADD COLUMN `addressState` VARCHAR(2) NULL,
    ADD COLUMN `addressStreet` VARCHAR(191) NULL,
    ADD COLUMN `addressZip` VARCHAR(8) NULL,
    ADD COLUMN `latitude` DOUBLE NULL,
    ADD COLUMN `longitude` DOUBLE NULL,
    ADD COLUMN `openingHours` JSON NULL;

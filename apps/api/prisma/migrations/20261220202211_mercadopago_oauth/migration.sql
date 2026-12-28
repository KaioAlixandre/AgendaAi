-- AlterTable
ALTER TABLE `shop` ADD COLUMN `mpConnectedAt` DATETIME(3) NULL,
    ADD COLUMN `mpOauthNonce` VARCHAR(64) NULL,
    ADD COLUMN `mpOauthVerifier` TEXT NULL,
    ADD COLUMN `mpRefreshToken` TEXT NULL,
    ADD COLUMN `mpTokenExpiresAt` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `messagetemplate` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed', 'welcome_paused', 'pix_key') NOT NULL;

-- AlterTable
ALTER TABLE `notification` MODIFY `type` ENUM('joined', 'almost', 'called', 'no_show', 'receipt', 'otp', 'welcome_open', 'welcome_closed', 'welcome_paused', 'pix_key') NOT NULL;

-- AlterTable
ALTER TABLE `shop` ADD COLUMN `pixKey` VARCHAR(77) NULL,
    ADD COLUMN `pixKeyName` VARCHAR(80) NULL,
    ADD COLUMN `pixKeyType` ENUM('cpf', 'cnpj', 'phone', 'email', 'random') NULL;

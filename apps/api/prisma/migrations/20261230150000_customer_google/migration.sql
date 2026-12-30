-- Conta do Google ligada ao cadastro do cliente (identificador "sub" do Google).
ALTER TABLE `Customer` ADD COLUMN `googleId` VARCHAR(191) NULL;
CREATE UNIQUE INDEX `Customer_googleId_key` ON `Customer`(`googleId`);

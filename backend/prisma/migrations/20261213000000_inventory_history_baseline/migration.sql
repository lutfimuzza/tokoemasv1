ALTER TABLE `stock_movements`
    ADD COLUMN `weightDelta` DECIMAL(12, 3) NULL;

CREATE TABLE `inventory_history_baselines` (
    `id` VARCHAR(191) NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `openingWeight` DECIMAL(12, 3) NOT NULL,
    `openingValue` DECIMAL(15, 2) NOT NULL,

    UNIQUE INDEX `inventory_history_baselines_branchId_key`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

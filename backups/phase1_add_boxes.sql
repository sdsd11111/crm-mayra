-- Fase 1: cajas de servicios adicionales (solo aditivo)
ALTER TABLE `Taxpayer`
  ADD COLUMN `anexoFrecuencia` VARCHAR(191) NULL,
  ADD COLUMN `anexosSocietariosDetalle` VARCHAR(191) NULL,
  ADD COLUMN `checkAnexoSocietario` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `checkGastosPersonales` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `checkPatrimonial` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `checkRetenciones` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `gastosPersonalesDetalle` VARCHAR(191) NULL,
  ADD COLUMN `patrimonialDetalle` VARCHAR(191) NULL,
  ADD COLUMN `region` VARCHAR(191) NULL,
  ADD COLUMN `retencionesDetalle` VARCHAR(191) NULL,
  ADD COLUMN `tipoRenta` VARCHAR(191) NULL;

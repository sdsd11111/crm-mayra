const fs=require("fs");
const sql="CREATE TABLE IF NOT EXISTS `AppSetting` (`key` VARCHAR(191) NOT NULL, `value` TEXT NOT NULL, `updatedAt` DATETIME(3) NOT NULL, PRIMARY KEY (`key`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n";
fs.writeFileSync("../backups/phase5_appsetting.sql", sql, {encoding:"utf8"});
console.log("sql listo");

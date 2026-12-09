ALTER TABLE "exercises" ALTER COLUMN "source" SET DEFAULT 'Rutina Club';--> statement-breakpoint
UPDATE "exercises" SET "source" = 'Rutina Club' WHERE "source" = 'easyGym';--> statement-breakpoint
UPDATE "foods" SET "source" = 'Rutina Club (receta estándar, ingredientes INS)' WHERE "source" = 'easyGym (receta estándar, ingredientes INS)';

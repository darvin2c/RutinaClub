ALTER TABLE "orgs" ALTER COLUMN "brand_color" SET DEFAULT '#ff5a1f';--> statement-breakpoint
-- El color de fábrica pasa del azul al naranja de Rutina Club: solo los gyms que siguen en el azul de fábrica.
UPDATE "orgs" SET "brand_color" = '#ff5a1f' WHERE "brand_color" = '#2563eb';

-- Módulo de Eventos: eventos da casa, feirantes (contatos) com taxa por evento, vendas do café e check-in do público.
-- CreateEnum
CREATE TYPE "HouseEventStatus" AS ENUM ('scheduled', 'cancelled');

-- AlterEnum


ALTER TYPE "IncomeSource" ADD VALUE 'event_vendor_fee';
ALTER TYPE "IncomeSource" ADD VALUE 'event_cafe';

-- AlterTable
ALTER TABLE "incomes" ADD COLUMN     "house_event_id" TEXT;

-- CreateTable
CREATE TABLE "house_events" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "start_time" TEXT,
    "end_time" TEXT,
    "status" "HouseEventStatus" NOT NULL DEFAULT 'scheduled',
    "audience_count" INTEGER,
    "cafe_sales_cents" INTEGER,
    "cafe_income_id" TEXT,
    "checkin_code" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "house_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "house_event_vendors" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "public_name" TEXT,
    "description" TEXT,
    "fee_cents" INTEGER NOT NULL,
    "income_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "house_event_vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "house_event_checkins" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "name" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "house_event_checkins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "house_events_cafe_income_id_key" ON "house_events"("cafe_income_id");

-- CreateIndex
CREATE UNIQUE INDEX "house_events_checkin_code_key" ON "house_events"("checkin_code");

-- CreateIndex
CREATE INDEX "house_events_organization_id_starts_on_idx" ON "house_events"("organization_id", "starts_on");

-- CreateIndex
CREATE UNIQUE INDEX "house_event_vendors_income_id_key" ON "house_event_vendors"("income_id");

-- CreateIndex
CREATE INDEX "house_event_vendors_contact_id_idx" ON "house_event_vendors"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "house_event_vendors_event_id_contact_id_key" ON "house_event_vendors"("event_id", "contact_id");

-- CreateIndex
CREATE INDEX "house_event_checkins_event_id_created_at_idx" ON "house_event_checkins"("event_id", "created_at");

-- CreateIndex
CREATE INDEX "incomes_house_event_id_idx" ON "incomes"("house_event_id");

-- AddForeignKey
ALTER TABLE "incomes" ADD CONSTRAINT "incomes_house_event_id_fkey" FOREIGN KEY ("house_event_id") REFERENCES "house_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_events" ADD CONSTRAINT "house_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_events" ADD CONSTRAINT "house_events_cafe_income_id_fkey" FOREIGN KEY ("cafe_income_id") REFERENCES "incomes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_vendors" ADD CONSTRAINT "house_event_vendors_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_vendors" ADD CONSTRAINT "house_event_vendors_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "house_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_vendors" ADD CONSTRAINT "house_event_vendors_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_vendors" ADD CONSTRAINT "house_event_vendors_income_id_fkey" FOREIGN KEY ("income_id") REFERENCES "incomes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_checkins" ADD CONSTRAINT "house_event_checkins_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "house_event_checkins" ADD CONSTRAINT "house_event_checkins_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "house_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Regras que o Prisma não expressa.
ALTER TABLE "house_events"
  ADD CONSTRAINT "house_events_valid_dates" CHECK ("starts_on" <= "ends_on"),
  ADD CONSTRAINT "house_events_audience_non_negative" CHECK ("audience_count" IS NULL OR "audience_count" >= 0),
  ADD CONSTRAINT "house_events_cafe_non_negative" CHECK ("cafe_sales_cents" IS NULL OR "cafe_sales_cents" >= 0);

ALTER TABLE "house_event_vendors"
  ADD CONSTRAINT "house_event_vendors_fee_non_negative" CHECK ("fee_cents" >= 0);

ALTER TABLE "house_event_checkins"
  ADD CONSTRAINT "house_event_checkins_rating_range" CHECK ("rating" BETWEEN 1 AND 5);

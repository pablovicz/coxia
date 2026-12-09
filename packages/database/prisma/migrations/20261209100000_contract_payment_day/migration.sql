-- Contrato de horas simplificado: um dia só (o de pagamento, cycle_day), em que entram as horas do
-- mês e vence a mensalidade. Sem dia de virada da agenda nem vencimento separado.
ALTER TABLE "resident_contracts" DROP COLUMN "booking_opens_day", DROP COLUMN "payment_due_day";

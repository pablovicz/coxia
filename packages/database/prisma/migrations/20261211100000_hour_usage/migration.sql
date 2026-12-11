-- Horas consumidas registradas pela equipe (uso da sala sem reserva): entram como "usadas" no saldo.
-- minutes é positivo (quanto foi usado); used_on é o dia local do uso.
ALTER TYPE "HourGrantKind" ADD VALUE 'usage';
ALTER TABLE "hour_grants" ADD COLUMN "used_on" DATE;

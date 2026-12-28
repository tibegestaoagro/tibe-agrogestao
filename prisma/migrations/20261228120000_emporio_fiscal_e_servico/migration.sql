-- Ajustes de 28/12 (Q601, Q606): só aditiva.
-- Os valores novos não são usados dentro desta migração (o Postgres não deixa usá-los na mesma transação).
ALTER TYPE "EmporioRole" ADD VALUE 'fiscal';

ALTER TYPE "EmporioConsumptionClass" ADD VALUE 'servico';

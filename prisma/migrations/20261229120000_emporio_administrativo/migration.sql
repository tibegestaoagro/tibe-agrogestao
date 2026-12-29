-- Ajustes de 29/12, plano 2 (Q624, Q631): só aditiva.
-- O valor novo não é usado dentro desta migração (o Postgres não deixa usá-lo na mesma transação).
ALTER TYPE "EmporioRole" ADD VALUE 'administrativo';

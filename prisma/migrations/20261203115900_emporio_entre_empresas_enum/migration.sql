-- Separada da principal: o valor novo do enum só pode ser usado depois de confirmado, e a principal precisa poder ser ensaiada numa transação com ROLLBACK.
ALTER TYPE "EmporioCostCenterSystemKey" ADD VALUE IF NOT EXISTS 'entre_empresas_receber';
ALTER TYPE "EmporioCostCenterSystemKey" ADD VALUE IF NOT EXISTS 'entre_empresas_pagar';

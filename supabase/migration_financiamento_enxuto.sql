-- Limpeza para bancos que já rodaram a primeira versão do financiamento:
-- o histórico do extrato e os dados fixos do contrato passaram para o código,
-- e a TR não tem mais lançamento manual por mês.
DROP TABLE IF EXISTS financiamento_prestacao;

ALTER TABLE financiamento
  DROP COLUMN IF EXISTS nome,
  DROP COLUMN IF EXISTS credor,
  DROP COLUMN IF EXISTS contrato,
  DROP COLUMN IF EXISTS valor_financiado,
  DROP COLUMN IF EXISTS prazo_meses,
  DROP COLUMN IF EXISTS juros_nominais_aa,
  DROP COLUMN IF EXISTS dia_vencimento,
  DROP COLUMN IF EXISTS saldo_inicial,
  DROP COLUMN IF EXISTS data_saldo_inicial,
  DROP COLUMN IF EXISTS numero_prestacao_inicial,
  DROP COLUMN IF EXISTS amortizacao_juros_inicial;

ALTER TABLE financiamento_tr DROP COLUMN IF EXISTS fonte;

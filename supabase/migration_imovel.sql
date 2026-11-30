-- Feature: Controle do apartamento (Giardini 303) — índices de correção
-- (INCC-M / IGP-M) e data do Habite-se.
-- O cronograma do contrato fica no código (lib/imovel/contrato.ts) e os
-- pagamentos vêm das despesas "Giardini" da tabela planejamento.

-- Variação mensal (%) de cada índice. fonte = 'bcb' (Banco Central) ou 'manual'.
CREATE TABLE IF NOT EXISTS imovel_indices (
  indice      TEXT        NOT NULL CHECK (indice IN ('INCC-M', 'IGP-M')),
  mes         DATE        NOT NULL,
  variacao    NUMERIC     NOT NULL,
  fonte       TEXT        NOT NULL DEFAULT 'bcb' CHECK (fonte IN ('bcb', 'manual')),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (indice, mes)
);

CREATE TABLE IF NOT EXISTS imovel_config (
  imovel      TEXT        PRIMARY KEY,
  habite_se   DATE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE imovel_indices    ENABLE ROW LEVEL SECURITY;
ALTER TABLE imovel_config     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_imovel_indices" ON imovel_indices;
CREATE POLICY "authenticated_imovel_indices" ON imovel_indices
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_imovel_config" ON imovel_config;
CREATE POLICY "authenticated_imovel_config" ON imovel_config
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

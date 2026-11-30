-- Feature: Planejamento dos balões do apartamento (informativo).
-- Valores previstos para compor cada balão; não gera despesas.

CREATE TABLE IF NOT EXISTS imovel_balao_plano (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  imovel      TEXT        NOT NULL DEFAULT 'giardini-303',
  parcela_id  TEXT        NOT NULL,
  descricao   TEXT        NOT NULL,
  valor       NUMERIC     NOT NULL CHECK (valor > 0),
  mes         DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS imovel_balao_plano_parcela_idx ON imovel_balao_plano (imovel, parcela_id);

ALTER TABLE imovel_balao_plano ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_imovel_balao_plano" ON imovel_balao_plano;
CREATE POLICY "authenticated_imovel_balao_plano" ON imovel_balao_plano
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

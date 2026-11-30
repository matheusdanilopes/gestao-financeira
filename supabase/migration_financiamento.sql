-- Feature: Controle do financiamento Monticello 605 (Caixa, SFH, PRICE + TR).
-- Mesmo padrão do Giardini: o pagamento de cada prestação vem da despesa
-- "Prestação Monticello" em Finanças → Despesas (tabela planejamento); estas
-- tabelas guardam o detalhamento do extrato, os parâmetros, os aportes extras
-- realizados e os cenários do simulador.

CREATE TABLE IF NOT EXISTS financiamento (
  id                         TEXT        PRIMARY KEY,
  nome                       TEXT        NOT NULL,
  credor                     TEXT,
  contrato                   TEXT,
  valor_financiado           NUMERIC     NOT NULL,
  prazo_meses                INTEGER     NOT NULL,
  juros_nominais_aa          NUMERIC     NOT NULL,           -- decimal: 0.0716 = 7,16% a.a.
  dia_vencimento             INTEGER     NOT NULL DEFAULT 1,
  tr_padrao_mensal           NUMERIC     NOT NULL DEFAULT 0.0012, -- decimal: 0.0012 = 0,12% a.m.
  seguro                     NUMERIC     NOT NULL,
  taxa_administracao         NUMERIC     NOT NULL,
  saldo_inicial              NUMERIC     NOT NULL,           -- saldo depois da prestação inicial
  data_saldo_inicial         DATE        NOT NULL,           -- vencimento da prestação inicial
  numero_prestacao_inicial   INTEGER     NOT NULL,
  amortizacao_juros_inicial  NUMERIC     NOT NULL,
  meta_quitacao              DATE,
  fontes                     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS financiamento_prestacao (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  financiamento_id    TEXT        NOT NULL REFERENCES financiamento(id) ON DELETE CASCADE,
  numero              INTEGER     NOT NULL,
  vencimento          DATE        NOT NULL,
  amortizacao_juros   NUMERIC,
  juros               NUMERIC,
  amortizacao         NUMERIC,
  seguro              NUMERIC,
  taxa                NUMERIC,
  correcao_monetaria  NUMERIC,
  tr_mes              NUMERIC,                               -- decimal
  valor_devido        NUMERIC,
  valor_pago          NUMERIC,                               -- segundo o extrato
  data_pagamento      DATE,
  saldo_devedor_apos  NUMERIC,
  origem              TEXT        NOT NULL DEFAULT 'manual' CHECK (origem IN ('extrato', 'manual')),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (financiamento_id, numero)
);

CREATE TABLE IF NOT EXISTS financiamento_amortizacao_extra (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  financiamento_id  TEXT        NOT NULL REFERENCES financiamento(id) ON DELETE CASCADE,
  data              DATE        NOT NULL,
  valor             NUMERIC     NOT NULL CHECK (valor > 0),
  fonte             TEXT        NOT NULL CHECK (fonte IN ('fgts', 'fgts_esposa', 'reserva', 'outro')),
  observacao        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS financiamento_cenario (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  financiamento_id  TEXT        NOT NULL REFERENCES financiamento(id) ON DELETE CASCADE,
  nome              TEXT        NOT NULL,
  parametros        JSONB       NOT NULL DEFAULT '{}'::jsonb, -- { aportes: [{ data, valor, fonte }] }
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS financiamento_extra_idx ON financiamento_amortizacao_extra (financiamento_id, data);
CREATE INDEX IF NOT EXISTS financiamento_cenario_idx ON financiamento_cenario (financiamento_id, created_at);

ALTER TABLE financiamento                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_prestacao         ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_amortizacao_extra ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_cenario           ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_financiamento" ON financiamento;
CREATE POLICY "authenticated_financiamento" ON financiamento
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_prestacao" ON financiamento_prestacao;
CREATE POLICY "authenticated_financiamento_prestacao" ON financiamento_prestacao
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_extra" ON financiamento_amortizacao_extra;
CREATE POLICY "authenticated_financiamento_extra" ON financiamento_amortizacao_extra
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_cenario" ON financiamento_cenario;
CREATE POLICY "authenticated_financiamento_cenario" ON financiamento_cenario
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- ─── Carga inicial ───────────────────────────────────────────────────────────

INSERT INTO financiamento (
  id, nome, credor, contrato, valor_financiado, prazo_meses, juros_nominais_aa, dia_vencimento,
  tr_padrao_mensal, seguro, taxa_administracao, saldo_inicial, data_saldo_inicial,
  numero_prestacao_inicial, amortizacao_juros_inicial, meta_quitacao, fontes
) VALUES (
  'monticello-605', 'Monticello 605', 'Caixa Econômica Federal (Habitação)', '878771350590-0',
  154160, 360, 0.0716, 1, 0.0012, 30.25, 25, 137390.24, '2026-12-01', 27, 1086.45, '2028-12-01',
  '{"fgtsSaldo":0,"fgtsUltimoUso":"2025-09","fgtsEsposaSaldo":0,"fgtsEsposaUltimoUso":null,"reservaSaldo":0,"reservaAporteMensal":0,"reservaPctCdi":1.2,"cdiAA":0.14,"fgtsJurosAA":0.03}'::jsonb
) ON CONFLICT (id) DO NOTHING;

-- Prestações 15 a 26 (Demonstrativo de Evolução, 30/11/2026) e 27 (app Habitação).
-- No PDF as prestações 20 e 22 mostram taxa 0,00, mas o devido só fecha com R$ 25,00.
INSERT INTO financiamento_prestacao (
  financiamento_id, numero, vencimento, amortizacao_juros, seguro, taxa, valor_devido, valor_pago,
  juros, amortizacao, correcao_monetaria, saldo_devedor_apos, origem
) VALUES
  ('monticello-605', 15, '2025-12-01', 1065.59, 29.95, 25, 1120.54, 1120.56, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 16, '2026-01-01', 1067.45, 29.98, 25, 1122.43, 1122.37, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 17, '2026-02-01', 1069.28, 30.00, 25, 1124.28, 1124.31, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 18, '2026-03-01', 1070.57, 30.02, 25, 1125.59, 1125.61, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 19, '2026-04-01', 1072.43, 30.05, 25, 1127.48, 1127.43, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 20, '2026-05-01', 1074.23, 30.08, 25, 1129.31, 1129.33, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 21, '2026-06-01', 1076.04, 30.10, 25, 1131.14, 1131.16, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 22, '2026-07-01', 1077.88, 30.12, 25, 1133.00, 1133.03, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 23, '2026-08-01', 1079.74, 30.16, 25, 1134.90, 1134.83, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 24, '2026-09-01', 1081.57, 30.18, 25, 1136.75, 1136.77, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 25, '2026-10-01', 1083.40, 30.21, 25, 1138.61, 1138.63, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 26, '2026-11-01', 1085.15, 30.23, 25, 1140.38, 1140.40, NULL, NULL, NULL, NULL, 'extrato'),
  ('monticello-605', 27, '2026-12-01', 1086.45, 30.25, 25, 1141.70, 1141.70, 821.34, 265.11, 164.41, 137390.24, 'extrato')
ON CONFLICT (financiamento_id, numero) DO NOTHING;

-- A despesa "Financiamento" é a prestação do Monticello: passa a ter o nome usado pelo módulo.
UPDATE planejamento SET item = 'Prestação Monticello' WHERE item = 'Financiamento';

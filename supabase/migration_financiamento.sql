-- Feature: Controle do financiamento Monticello 605 (Caixa, SFH, PRICE + TR).
-- Mesmo padrão do Giardini: os dados fixos do contrato e o histórico do extrato
-- (prestações 15 a 27) ficam no código (lib/financiamento/contrato.ts) e o
-- pagamento de cada prestação vem da despesa "Prestação Monticello" em
-- Finanças → Despesas (tabela planejamento). Aqui ficam só os parâmetros
-- editáveis, os aportes extras realizados, os cenários do simulador e a TR.

-- Parâmetros editáveis (uma linha por financiamento).
CREATE TABLE IF NOT EXISTS financiamento (
  id                  TEXT        PRIMARY KEY,
  tr_padrao_mensal    NUMERIC     NOT NULL DEFAULT 0.0012, -- decimal: 0.0012 = 0,12% a.m. (valor manual)
  tr_automatica       BOOLEAN     NOT NULL DEFAULT TRUE,   -- true: média dos últimos 12 meses do Banco Central
  seguro              NUMERIC     NOT NULL,
  taxa_administracao  NUMERIC     NOT NULL,
  meta_quitacao       DATE,
  fontes              JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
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

-- TR mensal do Banco Central (SGS 7811). mes = início do período:
-- a TR de nov/26 (01/11 a 01/12) corrige a prestação de 01/12.
CREATE TABLE IF NOT EXISTS financiamento_tr (
  mes         DATE        PRIMARY KEY,
  tr          NUMERIC     NOT NULL,            -- % ao mês (0.12 = 0,12%)
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS financiamento_extra_idx ON financiamento_amortizacao_extra (financiamento_id, data);
CREATE INDEX IF NOT EXISTS financiamento_cenario_idx ON financiamento_cenario (financiamento_id, created_at);

ALTER TABLE financiamento                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_amortizacao_extra ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_cenario           ENABLE ROW LEVEL SECURITY;
ALTER TABLE financiamento_tr                ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_financiamento" ON financiamento;
CREATE POLICY "authenticated_financiamento" ON financiamento
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_extra" ON financiamento_amortizacao_extra;
CREATE POLICY "authenticated_financiamento_extra" ON financiamento_amortizacao_extra
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_cenario" ON financiamento_cenario;
CREATE POLICY "authenticated_financiamento_cenario" ON financiamento_cenario
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_financiamento_tr" ON financiamento_tr;
CREATE POLICY "authenticated_financiamento_tr" ON financiamento_tr
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- ─── Carga inicial ───────────────────────────────────────────────────────────

INSERT INTO financiamento (id, tr_padrao_mensal, tr_automatica, seguro, taxa_administracao, meta_quitacao, fontes)
VALUES (
  'monticello-605', 0.0012, TRUE, 30.25, 25, '2028-12-01',
  '{"fgtsSaldo":0,"fgtsUltimoUso":"2025-09","fgtsEsposaSaldo":0,"fgtsEsposaUltimoUso":null,"reservaSaldo":0,"reservaAporteMensal":0,"reservaPctCdi":1.2,"cdiAA":0.14,"fgtsJurosAA":0.03}'::jsonb
) ON CONFLICT (id) DO NOTHING;

-- A despesa "Financiamento" é a prestação do Monticello: passa a ter o nome usado pelo módulo.
UPDATE planejamento SET item = 'Prestação Monticello' WHERE item = 'Financiamento';

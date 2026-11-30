-- TR mensal (Banco Central, SGS 7811) para o financiamento Monticello.
-- mes = início do período da TR (TR de nov/26 = 01/11 a 01/12, aplicada na prestação de 01/12).
CREATE TABLE IF NOT EXISTS financiamento_tr (
  mes         DATE        PRIMARY KEY,
  tr          NUMERIC     NOT NULL,            -- % ao mês (0.12 = 0,12%)
  fonte       TEXT        NOT NULL DEFAULT 'bcb' CHECK (fonte IN ('bcb', 'manual')),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE financiamento_tr ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated_financiamento_tr" ON financiamento_tr;
CREATE POLICY "authenticated_financiamento_tr" ON financiamento_tr
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- true: TR padrão da projeção = média dos últimos 12 meses publicados; false: valor manual.
ALTER TABLE financiamento ADD COLUMN IF NOT EXISTS tr_automatica BOOLEAN NOT NULL DEFAULT TRUE;

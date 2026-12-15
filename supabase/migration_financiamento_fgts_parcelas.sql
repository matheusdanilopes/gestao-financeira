-- Feature: uso do FGTS para pagar prestações do Monticello 605.
-- Não é amortização extra: saldo, juros e amortização seguem a tabela; o FGTS
-- só reduz o valor que sai do bolso em cada parcela (A pagar = parcela − FGTS).
-- Uso em 12/12/2026 (Caixa, contrato 878771350590-0, protocolo APP202600897515,
-- total R$ 10.959,12), cobrindo as parcelas 28 (jan/27) a 39 (dez/27).

CREATE TABLE IF NOT EXISTS financiamento_fgts_parcelas (
  financiamento_id  TEXT    NOT NULL REFERENCES financiamento(id) ON DELETE CASCADE,
  parcela_num       INT     NOT NULL CHECK (parcela_num > 0),
  mes               DATE    NOT NULL,            -- mês do vencimento (1º dia)
  valor_fgts        NUMERIC NOT NULL CHECK (valor_fgts >= 0),
  observacao        TEXT,
  PRIMARY KEY (financiamento_id, parcela_num)
);

ALTER TABLE financiamento_fgts_parcelas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_financiamento_fgts_parcelas" ON financiamento_fgts_parcelas;
CREATE POLICY "authenticated_financiamento_fgts_parcelas" ON financiamento_fgts_parcelas
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- Parcelas 28 (jan/27) a 39 (dez/27). 914,86 confirmado só na 28; editável por parcela.
INSERT INTO financiamento_fgts_parcelas (financiamento_id, parcela_num, mes, valor_fgts, observacao)
SELECT 'monticello-605', 27 + k, make_date(2027, k, 1), 914.86,
       'FGTS 12/12/2026 · Caixa contrato 878771350590-0 · protocolo APP202600897515 · total R$ 10.959,12'
FROM generate_series(1, 12) AS k
ON CONFLICT (financiamento_id, parcela_num) DO NOTHING;

UPDATE financiamento
SET fontes = jsonb_set(fontes, '{fgtsUltimoUso}', '"2026-12"'), updated_at = NOW()
WHERE id = 'monticello-605';

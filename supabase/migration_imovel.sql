-- Feature: Controle do apartamento (Giardini 303) — boletos pagos, índices de
-- correção (INCC-M / IGP-M) e data do Habite-se.
-- O cronograma do contrato fica no código (lib/imovel/contrato.ts).

CREATE TABLE IF NOT EXISTS imovel_pagamentos (
  imovel          TEXT        NOT NULL DEFAULT 'giardini-303',
  parcela_id      TEXT        NOT NULL,
  data_pagamento  DATE        NOT NULL,
  valor_pago      NUMERIC     NOT NULL CHECK (valor_pago > 0),
  valor_encargos  NUMERIC     NOT NULL DEFAULT 0 CHECK (valor_encargos >= 0),
  observacao      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (imovel, parcela_id)
);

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

ALTER TABLE imovel_pagamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE imovel_indices    ENABLE ROW LEVEL SECURITY;
ALTER TABLE imovel_config     ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "authenticated_imovel_pagamentos" ON imovel_pagamentos;
CREATE POLICY "authenticated_imovel_pagamentos" ON imovel_pagamentos
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_imovel_indices" ON imovel_indices;
CREATE POLICY "authenticated_imovel_indices" ON imovel_indices
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "authenticated_imovel_config" ON imovel_config;
CREATE POLICY "authenticated_imovel_config" ON imovel_config
  FOR ALL USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

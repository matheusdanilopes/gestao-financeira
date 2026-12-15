-- Prestação Monticello no planejamento com o FGTS das parcelas 28 a 39
-- (mes_referencia dez/26 a nov/27): previsto = parcela − FGTS 914,86.
-- Parcela 28 = R$ 1.143,56 (app da Caixa); 29 a 39 = projeção do app
-- (TR média de 12 meses em 15/12/2026). O app mantém esses valores em dia
-- sozinho ao abrir Imóveis → Monticello (sincronização do previsto).

-- Cria as despesas que faltavam (referência jun/27 a nov/27 → parcelas 34 a 39).
INSERT INTO planejamento (mes_referencia, categoria, item, responsavel, valor_previsto, pago, data_vencimento)
SELECT v.ref::date, 'Moradia', 'Prestação Monticello', 'Matheus', v.valor, false, v.venc::date
FROM (VALUES
  ('2027-06-01', '2027-07-01', 239.13),
  ('2027-07-01', '2027-08-01', 240.90),
  ('2027-08-01', '2027-09-01', 242.67),
  ('2027-09-01', '2027-10-01', 244.43),
  ('2027-10-01', '2027-11-01', 246.21),
  ('2027-11-01', '2027-12-01', 247.98)
) AS v(ref, venc, valor)
WHERE NOT EXISTS (
  SELECT 1 FROM planejamento p
  WHERE p.item ILIKE '%monticello%' AND p.item NOT ILIKE '[RECEITA]%' AND p.mes_referencia = v.ref::date
);

-- Ajusta as que já existiam e estão em aberto (referência dez/26 a mai/27 → parcelas 28 a 33).
UPDATE planejamento p SET valor_previsto = v.valor
FROM (VALUES
  ('2026-12-01', 228.70),
  ('2027-01-01', 230.35),
  ('2027-02-01', 232.10),
  ('2027-03-01', 233.86),
  ('2027-04-01', 235.62),
  ('2027-05-01', 237.38)
) AS v(ref, valor)
WHERE p.item = 'Prestação Monticello' AND p.pago = false AND p.mes_referencia = v.ref::date;

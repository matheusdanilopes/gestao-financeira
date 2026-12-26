-- Checkbox "Destinar a investimentos" da tela de Receitas.
-- Execute no SQL Editor do Supabase: https://app.supabase.com
--
-- A receita marcada continua no total de receitas, mas fica fora do saldo do mês
-- e soma na base das metas da tela de Investimentos (lib/faturaEfetiva.ts).
-- Idempotente. Se rodar migration_ia_leitura.sql de novo, rode esta em seguida:
-- ela substitui a vw_resumo_mensal de lá.

BEGIN;

ALTER TABLE public.planejamento
  ADD COLUMN IF NOT EXISTS para_investimento boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.planejamento.para_investimento IS
  'Só em receitas: true = destinada a investimentos. Conta no total de receitas, mas não no saldo do mês.';

-- Mesma view de migration_ia_leitura.sql, com a receita destinada a
-- investimentos fora do saldo e na coluna nova receita_investimento (no fim).
CREATE OR REPLACE VIEW public.vw_resumo_mensal
WITH (security_invoker = true) AS
WITH plan AS (
  SELECT
    p.mes_referencia AS mes,
    coalesce(p.responsavel, '') AS responsavel,
    coalesce(p.valor_previsto, 0) AS previsto,
    coalesce(p.valor_real, p.valor_previsto, 0) AS realizado,
    coalesce(p.pago, false) AS pago,
    coalesce(p.para_investimento, false) AS para_investimento,
    CASE
      WHEN btrim(p.item) = 'Receita Total' OR btrim(p.item) LIKE '[RECEITA]%' THEN 'receita'
      WHEN btrim(p.item) LIKE '[PRINCIPAL]%' OR btrim(p.item) ~* '^nubank\M' THEN 'principal'
      WHEN btrim(p.item) LIKE '[CARTAO1]%' THEN 'cartao1'
      WHEN btrim(p.item) LIKE '[CARTAO2]%' THEN 'cartao2'
      ELSE 'conta'
    END AS tipo
  FROM public.planejamento p
),
compras AS (
  SELECT
    (t.projeto_fatura - interval '1 month')::date AS mes,
    CASE
      WHEN t.cartao IS NULL OR t.cartao = 'nubank' THEN 'principal'
      WHEN t.cartao IN ('cartao1', 'cartao2') THEN t.cartao
    END AS tipo,
    coalesce(t.responsavel, '') AS responsavel,
    sum(CASE
      WHEN t.status = 'ESTORNADO' THEN 0
      WHEN t.status = 'ESTORNO' THEN CASE WHEN t.conciliacao_ref IS NULL THEN -t.valor ELSE 0 END
      ELSE t.valor
    END) AS lancado
  FROM public.transacoes_nubank t
  GROUP BY 1, 2, 3
),
-- Cartões extras somam tudo; o principal é calculado por responsável.
chaves AS (
  SELECT mes, tipo, CASE WHEN tipo = 'principal' THEN responsavel ELSE '' END AS responsavel
  FROM plan WHERE tipo IN ('principal', 'cartao1', 'cartao2')
  UNION
  SELECT mes, tipo, CASE WHEN tipo = 'principal' THEN responsavel ELSE '' END
  FROM compras WHERE tipo IS NOT NULL AND (tipo <> 'principal' OR responsavel <> '')
),
cartoes AS (
  SELECT
    k.mes, k.tipo, k.responsavel,
    coalesce(pl.previsto, 0) AS previsto,
    coalesce(pl.pagas, 0) AS pagas,
    coalesce(pl.realizado_pagas, 0) AS realizado_pagas,
    coalesce(cp.lancado, 0) AS lancado
  FROM chaves k
  LEFT JOIN LATERAL (
    SELECT sum(p.previsto) AS previsto,
           count(*) FILTER (WHERE p.pago) AS pagas,
           sum(p.realizado) FILTER (WHERE p.pago) AS realizado_pagas
    FROM plan p
    WHERE p.mes = k.mes AND p.tipo = k.tipo AND (k.tipo <> 'principal' OR p.responsavel = k.responsavel)
  ) pl ON true
  LEFT JOIN LATERAL (
    SELECT sum(c.lancado) AS lancado
    FROM compras c
    WHERE c.mes = k.mes AND c.tipo = k.tipo AND (k.tipo <> 'principal' OR c.responsavel = k.responsavel)
  ) cp ON true
),
efetivo AS (
  SELECT c.*,
    CASE
      WHEN c.pagas > 0 THEN c.realizado_pagas
      WHEN c.lancado > 0 THEN c.lancado
      ELSE c.previsto
    END AS efetivo
  FROM cartoes c
),
meses AS (
  SELECT mes FROM plan UNION SELECT mes FROM efetivo
),
por_mes AS (
  SELECT
    m.mes,
    coalesce((SELECT sum(previsto) FROM plan p WHERE p.mes = m.mes AND p.tipo = 'receita'), 0) AS receita,
    coalesce((SELECT sum(previsto) FROM plan p WHERE p.mes = m.mes AND p.tipo = 'receita' AND p.para_investimento), 0) AS receita_investimento,
    coalesce((SELECT sum(CASE WHEN pago THEN realizado ELSE 0 END) FROM plan p WHERE p.mes = m.mes AND p.tipo = 'receita'), 0) AS receita_recebida_marcada,
    coalesce((SELECT sum(CASE WHEN pago THEN realizado ELSE previsto END) FROM plan p WHERE p.mes = m.mes AND p.tipo = 'conta'), 0) AS contas,
    coalesce((SELECT sum(previsto) FROM plan p WHERE p.mes = m.mes AND p.tipo = 'conta'), 0) AS contas_previstas,
    coalesce((SELECT sum(previsto) FROM plan p WHERE p.mes = m.mes AND p.tipo <> 'receita'), 0) AS total_planejado,
    coalesce((SELECT sum(efetivo) FROM efetivo e WHERE e.mes = m.mes AND e.tipo = 'principal'), 0) AS fatura_principal,
    coalesce((SELECT sum(efetivo) FROM efetivo e WHERE e.mes = m.mes AND e.tipo = 'cartao1'), 0) AS fatura_cartao1,
    coalesce((SELECT sum(efetivo) FROM efetivo e WHERE e.mes = m.mes AND e.tipo = 'cartao2'), 0) AS fatura_cartao2,
    coalesce((SELECT sum(lancado) FROM efetivo e WHERE e.mes = m.mes), 0) AS compras_lancadas,
    coalesce((SELECT bool_and(pagas > 0) FROM efetivo e WHERE e.mes = m.mes AND (e.previsto > 0 OR e.lancado > 0)), false) AS faturas_pagas,
    EXISTS (SELECT 1 FROM plan p WHERE p.mes = m.mes) AS tem_planejamento
  FROM meses m
)
SELECT
  mes,
  (mes + interval '1 month')::date AS fatura,
  round(receita, 2) AS receita,
  round(receita_recebida_marcada, 2) AS receita_recebida_marcada,
  round(contas, 2) AS contas,
  round(contas_previstas, 2) AS contas_previstas,
  round(fatura_principal, 2) AS fatura_principal,
  round(fatura_cartao1, 2) AS fatura_cartao1,
  round(fatura_cartao2, 2) AS fatura_cartao2,
  round(fatura_principal + fatura_cartao1 + fatura_cartao2, 2) AS faturas,
  round(compras_lancadas, 2) AS compras_lancadas,
  faturas_pagas,
  round(contas + fatura_principal + fatura_cartao1 + fatura_cartao2, 2) AS total_gastos,
  round(receita - receita_investimento - (contas + fatura_principal + fatura_cartao1 + fatura_cartao2), 2) AS saldo,
  round(receita - receita_investimento - total_planejado, 2) AS saldo_previsto,
  (mes < date_trunc('month', current_date)::date) AS mes_fechado,
  tem_planejamento,
  round(receita_investimento, 2) AS receita_investimento
FROM por_mes;

COMMENT ON VIEW public.vw_resumo_mensal IS 'Receita, contas, faturas e saldo de cada mês do planejamento — a mesma conta do Dashboard. receita = prevista (todas); receita_investimento = parte dela destinada a investimentos, fora do saldo; faturas = pago na linha do cartão, ou compras lançadas da fatura do mês seguinte, ou previsto. Fonte certa para "quanto gastamos/sobrou no mês". Ignore os meses com tem_planejamento = false (só compras, sem orçamento).';

COMMIT;

-- A API do Supabase precisa enxergar a coluna nova.
NOTIFY pgrst, 'reload schema';

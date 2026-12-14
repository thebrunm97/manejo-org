-- O CHECK de tipo das tabelas financeiras passa a ser 'RECEITA'/'DESPESA'
-- (maiúsculas) em qualquer banco montado a partir das migrations.
--
-- 20260402120000_create_operational_tables cria transacoes_financeiras com
-- CHECK (tipo IN ('receita', 'despesa')). 20260525_create_financial_ledger
-- declara o CHECK em maiúsculas, mas com CREATE TABLE IF NOT EXISTS e
-- ADD COLUMN IF NOT EXISTS: como a tabela e a coluna já existem, nada muda e
-- o CHECK minúsculo fica. Produção foi corrigida fora das migrations; o
-- staging (montado a partir do repo) ficou com o minúsculo, e toda compra com
-- valor falhava com "violates check constraint transacoes_financeiras_tipo_check"
-- (rpc_registrar_compra_insumo grava 'DESPESA' desde
-- 20261014120000_fix_tipo_transacao_maiusculo). Pego pelo TestExpenseMutationE2E
-- em 2026-12-08.
--
-- categorias_financeiras: mesma causa; em produção tem o CHECK em maiúsculas,
-- no staging não tem nenhum.
--
-- Idempotente. Em produção o resultado é o mesmo CHECK que já existe.

UPDATE public.transacoes_financeiras SET tipo = upper(tipo) WHERE tipo <> upper(tipo);
ALTER TABLE public.transacoes_financeiras DROP CONSTRAINT IF EXISTS transacoes_financeiras_tipo_check;
ALTER TABLE public.transacoes_financeiras
    ADD CONSTRAINT transacoes_financeiras_tipo_check CHECK (tipo IN ('RECEITA', 'DESPESA'));

UPDATE public.categorias_financeiras SET tipo = upper(tipo) WHERE tipo <> upper(tipo);
ALTER TABLE public.categorias_financeiras DROP CONSTRAINT IF EXISTS categorias_financeiras_tipo_check;
ALTER TABLE public.categorias_financeiras
    ADD CONSTRAINT categorias_financeiras_tipo_check CHECK (tipo IN ('RECEITA', 'DESPESA'));

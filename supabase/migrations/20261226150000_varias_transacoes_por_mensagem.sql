-- Caminho: supabase/migrations/20261226150000_varias_transacoes_por_mensagem.sql
-- Descrição: uma mensagem pode gerar várias transações financeiras (DT-176).
--
-- O índice antigo aceitava uma transação por mensagem. "Comprei calcário por 150
-- e torta de mamona por 320" gravava só a primeira; a segunda voltava sem ID,
-- mesmo depois do SIM. Quem evita a duplicata hoje é a idempotency_key, que é
-- uma por registro e tem índice único próprio. A regra antiga continua valendo
-- só para linha sem essa chave.

DROP INDEX IF EXISTS public.idx_unique_raw_payload_transacoes;

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_raw_payload_transacoes_sem_chave
    ON public.transacoes_financeiras (raw_payload_id)
    WHERE raw_payload_id IS NOT NULL AND idempotency_key IS NULL;

CREATE INDEX IF NOT EXISTS idx_transacoes_financeiras_raw_payload_id
    ON public.transacoes_financeiras (raw_payload_id)
    WHERE raw_payload_id IS NOT NULL;

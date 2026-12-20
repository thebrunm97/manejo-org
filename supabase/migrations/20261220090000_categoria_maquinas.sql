-- Comprar um trator caía em "Manutenção" (reparo do que já existe), porque não
-- havia categoria para a compra de máquina. O painel lê as categorias daqui; o
-- bot usa a mesma lista em categoriasDespesa (internal/mcp/tools_financeiro.go).
INSERT INTO public.categorias_financeiras (nome, tipo, descricao) VALUES
('Máquinas e Equipamentos', 'DESPESA', 'Compra de máquinas, veículos, implementos, equipamentos e ferramentas')
ON CONFLICT (nome) DO NOTHING;

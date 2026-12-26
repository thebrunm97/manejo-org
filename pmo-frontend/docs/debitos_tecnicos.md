# Débitos Técnicos - Frontend (ManejoOrg)

Lista única do que está em aberto no `pmo-frontend`. A auditoria de 2026-03-20 ([FRONTEND_TECH_DEBT.md](../FRONTEND_TECH_DEBT.md)) foi conferida item a item contra o código em 2026-12-26 e está encerrada; o que sobrou dela está aqui. Débitos do bot ficam em [`pmo-bot-go/docs/debitos_tecnicos.md`](../../pmo-bot-go/docs/debitos_tecnicos.md).

## Em aberto

| Item | Por que importa | O que fazer |
|---|---|---|
| **Insumos do plano fora do pacote da cooperativa** | O ZIP da cooperativa lê a tabela `pmo_manejo`, que só recebe o que é registrado pelo bot. Os insumos da seção 8 do plano ficam só no `form_data`. O app tentava copiar para a tabela, mas a cópia sempre falhou (faltava o `pmo_id`) e, se funcionasse, apagaria os registros do bot. Foi retirada. | Fazer a exportação (`rpc_exportar_organizacao`) ler também a seção 8. |
| **Funções do banco sem uso** | `upsert_pmo_relacoes` e `sync_culturas_anuais` não são mais chamadas pelo app. A primeira apaga a tabela do plano antes de gravar. | Apagar por migração quando nenhum aparelho estiver com a versão antiga. |
| **Telas sem conferência visual** | Os testes rodam em `jsdom`; o que mudou em 2026-12-26 não foi visto num celular. | Roteiro em celular: sem internet, perfil, plano e Monitor ao Vivo. |
| **`any` no código** | São cerca de 480 linhas. O lint tem a regra desligada. | Ligar `no-explicit-any` por pasta, começando por `services/`. |
| **Arquivos grandes** | `FarmMap`, `PropertyProfilePage`, `LandingPage` e `TalhaoDetailsDrawer` passam de 700 linhas. Funcionam e não atrapalham quem usa. | Dividir quando for mexer neles, não antes. |
| **`select('*')`** | Cerca de 30 consultas trazem colunas que a tela não usa. O RLS limita as linhas à própria pessoa, então é gasto de internet, não vazamento. | Listar as colunas nas telas mais abertas primeiro. |
| **Tamanho do app** | A primeira visita baixa cerca de 1 MB comprimido; o mapa é 0,28 MB. | Medir em 3G antes de mexer. |

## Resolvido em 2026-12-26

- **Sem internet:** fila que não perde nem duplica, com tela de pendências; o app abre sem sinal; a data do registro é a do dia em que foi feito.
- **Formulário do plano:** o último texto digitado não se perde; a seção 9 usa o plano aberto na tela.
- **Perfil:** telefone de Moçambique não é mais cortado; escolha entre resposta em texto ou em texto e áudio; o número do WhatsApp muda só pelo código enviado do próprio número.
- **Menu:** "Minhas Culturas" saiu (só mostrava "Em breve"); volta quando a página existir.
- **Diário de campo:** o filtro por período usa o dia local; só a versão visível da lista é montada.
- **Código:** ESLint com TypeScript e React Hooks, sem nenhum aviso, e obrigatório no CI; dados de produtor fora do console do navegador; ícones do app no formato e no tamanho certos; telas da administração fora do download do produtor.
- **Já estavam prontos e seguiam na lista:** "CORRIGIR" no pH, toque em talhão pequeno, botão "Gerenciar" e contraste do seletor de idioma.

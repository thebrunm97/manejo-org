# ⚙️ FSM — Finite State Machine (Orquestrador)

## Visão Geral
A FSM (Máquina de Estados Finitos) controla o fluxo conversacional de cada produtor no WhatsApp. Após a refatoração recente, o sistema evoluiu de um modelo monolítico para uma arquitetura de **Orquestrador e Handlers Especializados**, melhorando a manutenibilidade e a clareza da lógica de negócio.

## Arquitetura de Decomposição

O arquivo `internal/state/fsm.go` agora atua estritamente como o **Orquestrador Principal** (`ProcessMessage`), responsável por:
1.  **Resolução de Contexto**: Identificar o produtor e o PMO ativo via Supabase.
2.  **Processamento de Mídia**: Orquestrar transcrição de áudio (Groq) e visão computacional (Gemini).
3.  **Roteamento de Intenção**: Filtragem inicial e despacho para o handler correto.
4.  **Gestão de Estados Ativos**: Invocar o handler correspondente se houver uma "entrevista" em curso.

A lógica específica de cada domínio foi movida para arquivos dedicados:

| Arquivo | Responsabilidade |
|---------|------------------|
| `handlers_manejo.go` | Registro de atividades agrícolas (Plantio, Manejo, Colheita). |
| `handlers_financeiro.go` | Fluxo de caixa, compras de insumos e vendas (Phases 03+). |
| `handlers_limpeza.go` | Comandos de reset de estado e limpeza de logs. |
| `specialized_handlers.go` | Handlers para estados complexos (AguardandoQuantidade, Dúvida Técnica). |
| `utils.go` | Funções auxiliares de parsing, feedback via WhatsApp/TTS e métricas. |

## Diagrama de Estados

```mermaid
stateDiagram-v2
    [*] --> StateInitial
    StateInitial --> StateAguardandoQuantidade: Registro sem quantidade ou NeedsInfo=true
    StateInitial --> StateAguardandoCompra: Compra sem fornecedor
    StateInitial --> StateInitial: Resposta completa / Dúvida técnica
    
    StateAguardandoQuantidade --> StateInitial: Quantidade informada -> Salvar (Manejo Handler)
    StateAguardandoQuantidade --> StateAguardandoQuantidade: Quantidade inválida
    
    StateAguardandoCompra --> StateInitial: Fornecedor informado -> Salvar (Financeiro Handler)
    StateAguardandoCompra --> StateAguardandoCompra: Dados incompletos
```

## Tabela de Estados (pmo-bot-go)

| Estado | Nome no Código | Descrição |
|--------|----------------|-----------|
| **Inicial** | `StateInitial` ("") | Estado padrão. O bot aguarda uma nova intenção do usuário. |
| **Aguardando Quantidade** | `StateAguardandoQuantidade` | Disparado quando um registro de atividade é detectado mas a quantidade não foi extraída. |
| **Aguardando Compra** | `StateAguardandoCompra` | Disparado especificamente para "Compra/Aquisição" quando o fornecedor é omitido. |

### Texto ou áudio (Brasil e Moçambique)

Logo depois de criar o cadastro, o bot pergunta, por escrito e em áudio, como a pessoa prefere as respostas (`escolhendo_formato_resposta`, em `onboarding_formato.go`). A escolha fica em `profiles.preferencia_resposta`, e a conversa segue para o sítio ou a machamba. Resposta curta não entendida é perguntada mais uma vez; na segunda, segue por texto. DEPOIS também segue por texto. Outro assunto é respondido, e depois vem o lembrete. Sem TTS configurado, a pergunta não aparece.

"Ajuda" (e "/ajuda", "menu", "o que você faz?") é respondida antes da IA com texto fixo e não muda a etapa em andamento (`ajuda.go`). Quem nunca escolheu o formato recebe, uma vez só, um aviso do *modo áudio* no fim de uma resposta.

### Cadastro guiado do sítio (Brasil)

Começa logo depois da escolha entre texto e áudio ou quando o produtor manda "cadastrar meu sítio". Código em `onboarding_sitio_br.go` (etapas) e `onboarding_sitio_br_dados.go` (leitura das respostas e medidas). Moçambique tem o passo próprio, em `onboarding_machamba_mz.go`.

| Estado | O bot espera | Depois |
|--------|--------------|--------|
| `aguardando_sitio_br` | município e nome do sítio | resumo |
| `confirmando_sitio_br` | SIM, NÃO ou a correção | cria propriedade e PMO |
| `aguardando_areas_br` | áreas, tamanhos e canteiros | resumo |
| `confirmando_areas_br` | SIM, NÃO ou a correção | cria áreas e canteiros |
| `aguardando_ponto_br` | o pino do WhatsApp, ou NÃO | resumo |
| `confirmando_ponto_br` | SIM ou NÃO | grava latitude e longitude |

- Quem já tem propriedade começa nas áreas. DEPOIS encerra em qualquer etapa, e o encerramento traz o link do mapa.
- Outro assunto limpa o estado, segue para o atendimento normal e, após a resposta, o bot lembra como retomar.
- O webhook só deixa passar localizações nos dois últimos estados (`EsperaPontoBR`); nos outros, avisa que não as abre.
- O estado fica em memória por 45 min e se perde num deploy. O que já teve SIM está gravado, e "cadastrar meu sítio" continua dali.

## LoopGuard (Anti-Recursão)

O sistema utiliza um mecanismo de **LoopGuard** para evitar que a IA entre em loops infinitos ou gaste tokens desnecessariamente.

- **Implementação:** `internal/mcp/server.go` (`type LoopGuard`, próximo à linha 33)
- **Funcionamento:** Bloqueia se a mesma ferramenta for chamada repetidamente além do limite configurado — `internal/state/fsm.go` usa `NewLoopGuard(2)` e `internal/webhook/handler.go` usa `NewLoopGuard(3)`, ou seja, o limite não é um número único de "5 iterações", varia por caller.

## Guia: Como Adicionar um Novo Fluxo/Estado

Para estender a lógica de conversação, siga o padrão modular:

1.  **Definir Constante**: Adicione o novo estado em `internal/state/fsm.go`.
2.  **Identificar o Domínio**: Verifique se a lógica pertence a Manejo, Financeiro ou um novo domínio.
3.  **Criar o Handler**: Implemente a função de processamento no arquivo de handler correspondente (ex: `handlers_manejo.go`).
4.  **Registrar no Orquestrador**:
    *   No switch de `ProcessMessage` (para intenções novas).
    *   No switch de `handleActiveState` (para recuperação de estados pendentes).
5.  **Limpeza**: Sempre chame `historyManager.ClearFSMState(phone)` após concluir o fluxo com sucesso.

# Changelog ManejoORG

Todas as mudanças notáveis neste projeto serão documentadas neste arquivo.

## [0.32.0] - 2026-12-26 - "Cooperativa mais clara"

Membros, demandas e produção da organização agora ficam em abas, com tutorial em cada uma.

### 🚀 Melhorias
* Painel da cooperativa refeito: três abas no lugar dos botões, letras maiores e menos enfeite.
* Tutorial em cada aba da organização. Toque no "?" para rever.

### 🐛 Correções
* Nova demanda: a unidade (kg, caixas) não fica mais cortada pelo campo de preço.
* Nome da organização não é mais partido no meio da palavra.
* Área das propriedades: quando falta no cadastro, soma os talhões em vez de mostrar 0 ha.
* Saúde do solo: avisa quando a propriedade fica fora de Minas Gerais, de onde vêm as faixas.

## [0.31.0] - 2026-12-26 - "Converse sobre o seu solo"

O assistente do WhatsApp agora entende o laudo de solo.

### ✨ Novidades
* Pergunte ao assistente no WhatsApp se o seu solo está bom para uma cultura: ele responde com a mesma faixa e a mesma fonte do aplicativo.
* Conversão de pH entre água e CaCl₂, no aplicativo e no WhatsApp. É uma estimativa: vale o número do laudo.
* Fósforo por Mehlich ou por resina: cada método é comparado com a sua própria tabela.
* Plano Pro: o aplicativo lê o laudo de solo em PDF e preenche a análise. Você confere antes de salvar. Por enquanto, só laudos da Ubersolo.

### 🐛 Correções
* Assistente: a consulta aos talhões do plano falhava. Agora ele vê a cultura, a área e a análise de solo.

## [0.30.1] - 2026-12-26 - "O plano de manejo, do seu jeito"

Pedir ajuda com o plano no WhatsApp ficou mais fácil.

### 🚀 Melhorias
* Plano de manejo no WhatsApp: não precisa saber o comando nem as partes. Peça ajuda do seu jeito, e o assistente mostra a lista.

## [0.30.0] - 2026-12-26 - "Solo ideal para cada cultura"

A saúde do solo agora compara o laudo com o que a cultura do talhão precisa.

### ✨ Novidades
* Faixas ideais de pH, V% e fósforo por cultura, com a fonte na tela.
* Análise de solo: o formulário pergunta se o pH foi medido em água ou em CaCl₂.
* Talhão: em Editar, agora dá para informar a cultura.

### 🐛 Correções
* Os dados da análise de solo e as cores do talhão agora ficam salvos. Antes, sumiam ao reabrir.
* Fósforo: o ideal muda conforme a argila do solo. Sem a cultura ou a argila, o app pede a informação em vez de julgar.
* Mapa: ao tocar em um talhão, ele aparece inteiro acima do card, e o balão não cobre mais a etiqueta com o nome.
* Área do talhão: o croqui, o mapa e o card mostram o mesmo número. Antes, alguns apareciam com 0 m².
* Croqui e Satélite: o botão fica no alto da tela no celular, sem se esconder atrás da barra do aparelho.

## [0.29.0] - 2026-12-26 - "Plano de manejo pelo WhatsApp"

Agora o assistente preenche partes do plano com você, conversando.

### ✨ Novidades
* Mande "plano de manejo" no WhatsApp: o assistente faz uma pergunta por vez, por texto ou áudio.
* Cinco partes: colheita, depois da colheita, venda, registros e reclamações de clientes.
* O que já está no seu caderno vira sugestão de resposta.
* Cada parte só é salva depois do seu SIM. Dá para parar e continuar outro dia.

### 🐛 Correções
* Salvar o plano no aplicativo não apaga mais o que mudou pelo WhatsApp ou em outro aparelho. Se a mesma parte mudou nos dois, você escolhe qual vale.

## [0.28.1] - 2026-12-26 - "Avisos que dizem o que falta"

Quando falta uma informação, o aplicativo agora diz que falta, em vez de parecer um problema.

### 🚀 Melhorias
* Análise de solo do talhão: dá para preencher matéria orgânica e fósforo.

### 🐛 Correções
* Saúde do solo: o que não foi preenchido aparece como "Sem dado", e não como "Baixo". Valores com vírgula são lidos certo.
* Previsão do tempo: quando não há previsão, o painel explica o motivo. Se ela estiver atrasada, mostra a data certa.

## [0.28.0] - 2026-12-26 - "Tutorial em todas as seções"

O passo a passo que já existia no painel, no caderno e no mapa chegou às outras telas do menu.

### ✨ Novidades
* Tutoriais: planos de manejo, financeiro, dados da propriedade, perfil, mural e cooperativa. Toque no "?" para rever.

### 🚀 Melhorias
* Painel do talhão no celular: nome inteiro, botões com nome e menos espaço em branco.

### 🐛 Correções
* Canteiros: largura e comprimento não ficam mais um por cima do outro, e dá para editar e excluir pelo celular.
* Talhão sem desenho: "Demarcar área no mapa" abre o mapa e guarda a área no próprio talhão, sem criar outro.

## [0.27.0] - 2026-12-26 - "Descubra o que dá lucro"

O financeiro agora responde de onde vem o seu dinheiro: de qual área e de qual cultura.

### ✨ Novidades
* Filtros no financeiro: talhão, canteiro, cultura e tipo de produção, sozinhos ou combinados.
* Lucro por: compare áreas, canteiros, culturas e tipos de produção. Toque em um para ver só ele.
* Aviso de gastos que não dizem de qual cultura ou área são, para o lucro não parecer maior do que é.

### 🐛 Correções
* Gráfico do financeiro: talhão com prejuízo não aparecia, e as cores podiam sair trocadas.
* Financeiro no celular: cartões e gráfico cabem melhor na tela.

## [0.26.0] - 2026-12-26 - "Vendas entram no financeiro"

O que você vende e gasta no caderno agora aparece no financeiro, ligado ao talhão.

### ✨ Novidades
* Venda: o total é calculado pela quantidade e o preço, ou você digita só o total. Ele entra sozinho no financeiro.
* Venda: dá para dizer de qual talhão ou canteiro saiu, no aplicativo e no WhatsApp.
* Custos de manejo, colheita e compra anotados no aplicativo também entram no financeiro.

### 🚀 Melhorias
* Corrigir, cancelar ou apagar um registro acerta o financeiro junto.
* WhatsApp: "Talhão 1, canteiro 3" agora é ligado ao talhão e ao canteiro cadastrados.

### 🐛 Correções
* Registros feitos pelo WhatsApp que não apareciam no Diário de Campo agora aparecem.
* Ao corrigir um registro, o valor já anotado aparece na tela.
* Venda: a tela mostra qual campo falta preencher.

## [0.25.0] - 2026-12-26 - "O aplicativo mostra o caminho"

Quem abre uma tela pela primeira vez agora vê, passo a passo, o que dá para fazer nela.

### ✨ Novidades
* Tutoriais: o painel, o caderno e o mapa mostram o que fazer na primeira visita. Toque no "?" para rever.

### 🐛 Correções
* Desenho do talhão: desfazer apaga só o último ponto, e não o desenho inteiro.
* Novo Talhão: o botão abre o mapa para desenhar, e no celular há como voltar para os cartões.

## [0.24.1] - 2026-12-26 - "Sem barras de rolagem no celular"

Um ajuste pequeno para quem usa o ManejoOrg pelo celular.

### 🐛 Correções
* Barras de rolagem: não aparecem mais no celular. Para rolar, é só deslizar o dedo.
* Detalhes de uma conversa no painel de administração: a tela não fica mais cortada à direita.

## [0.24.0] - 2026-12-26 - "Aplicativo melhor no celular e plano que salva de verdade"

Muita gente usa o ManejoOrg só pelo celular, às vezes sem sinal. Esta versão cuida disso: telas que cabem e se leem, e registros que não se perdem sem internet.

### ✨ Novidades
* Sem internet: o aplicativo abre, você registra, e tudo vai para a nuvem quando o sinal voltar. Um botão mostra o que ainda falta enviar.
* Texto ou áudio: escolha no seu perfil, ou na conversa, como o assistente responde.
* Quem ajuda no sítio: veja no aplicativo quem são seus ajudantes, remova quem saiu e saiba quem fez cada registro.
* Cooperativa: encerre uma demanda ou retire uma oferta pelo aplicativo.

### 🚀 Melhorias
* Telas do celular: diário de campo, plano de manejo, cooperativa, cadastro e troca de propriedade refeitos para telas pequenas.
* Colheita no painel: caixas e quilos não se misturam mais na soma.
* Respostas mais curtas e diretas no WhatsApp.

### 🐛 Correções
* Plano de manejo: editar um plano que já existia não salvava. Agora salva.
* Contorno dos talhões: voltou a aparecer no mapa.
* Letra branca: textos sumiam em celulares no modo escuro.
* Duas compras na mesma mensagem: agora as duas são gravadas.
* PDF do plano sai completo, e a etiqueta com QR code não sai mais em branco.

## [0.23.0] - 2026-12-20 - "Lembretes, ajudantes e a cooperativa de ponta a ponta"

O assistente passou a lembrar você das tarefas, a conversar com quem ajuda no sítio e a avisar sobre as ofertas da cooperativa.

### ✨ Novidades
* Lembretes: peça na conversa ("me lembra de irrigar amanhã às 7") e receba o aviso na hora. Responda "já fiz" quando terminar.
* Ajudantes: convide pelo WhatsApp quem trabalha com você. A pessoa registra do próprio número, na sua propriedade.
* Cadastro pela conversa: sítio, localização e áreas são cadastrados direto no WhatsApp.
* Mude o nome e a localização da propriedade pela conversa.
* Demandas da cooperativa: da publicação à oferta aceita, com aviso no WhatsApp.
* Exportar dados da organização: a coordenação baixa, num arquivo só, o caderno de campo, os insumos e os planos de todos os produtores.
* Termos de Uso e Política de Privacidade publicados no site, explicando o que é feito com os seus dados.

### 🚀 Melhorias
* Você confirma antes de gravar: plantio, manejo e colheita só entram no caderno depois do seu "sim", com a data e o local à vista.
* Respostas mais rápidas, e previsão do tempo sem espera.
* Se o assistente estiver fora do ar, sua mensagem fica guardada e é respondida depois.
* Privacidade: menos dados pessoais circulam entre os sistemas, e a página pública do QR code não mostra o que não deve.
* Moçambique: datas de sementeira por região, fichas técnicas das variedades do IIAM, batata reno e o manual da doença de Newcastle nas aves.

### 🐛 Correções
* O assistente não diz mais que salvou algo que não foi salvo.
* Plantio era gravado com quantidade zero.
* Compra de máquina entra como despesa, não como insumo.

## [0.22.0] - 2026-10-29 - "Seu caderno na conversa: consulta, PDF e criação de aves"

Além de registrar, agora dá para perguntar. O assistente mostra o que está no caderno, soma e envia em PDF.

### ✨ Novidades
* Consulte o caderno pelo WhatsApp: "o que colhi este mês?", com a soma por produto.
* Caderno de campo em PDF, enviado na própria conversa.
* Criação de aves: registre e acompanhe lotes pelo WhatsApp.
* Cultura nova no caderno vira sugestão para a Seção 2 do plano.

### 🚀 Melhorias
* Aviso de registro repetido: o assistente pergunta antes de gravar a mesma coisa duas vezes.
* Compras: o assistente pergunta o tipo do insumo e o peso da embalagem quando faltam.

## [0.21.0] - 2026-10-10 - "ManejoOrg em Moçambique"

O assistente passou a atender também produtores de Moçambique, com o vocabulário, a moeda e o calendário de lá.

### ✨ Novidades
* Janela de sementeira por zona agroecológica de Moçambique, com a fonte da informação.
* Cadastro da machamba com distrito e província, em português de Moçambique.
* Valores em metical e base técnica própria do país.

### 🚀 Melhorias
* Menos consumo de internet: respostas em texto por padrão e áudios menores.
* Mapa: tocar no talhão com o dedo ficou mais fácil.

### 🐛 Correções
* Datas e horários seguem o fuso de cada produtor.

## [0.20.0] - 2026-09-08 - "Mapa por satélite, novos canais de atendimento e blindagem de dados 🛰️"

Um mês inteiro de trabalho de bastidor: o mapa da propriedade ganhou visão de satélite com saúde da lavoura por talhão, o assistente passou a atender também por Telegram e Chat Web (além do WhatsApp), e a plataforma migrou para infraestrutura própria com uma varredura de segurança que fechou uma série de brechas de isolamento entre contas. Também entra a primeira consulta de janela de plantio usando dados oficiais do MAPA (ZARC).

### ✨ Funcionalidades (Features)
* **Mapa por Satélite com NDVI:** Novo painel de camadas no mapa da propriedade, com imagens de satélite (Google Tiles, com fallback Esri) via Google Earth Engine e cálculo do NDVI médio dentro do polígono de cada talhão — um indicador visual de vigor da lavoura direto no mapa.
* **Janela de Plantio (ZARC/MAPA):** Nova consulta que cruza cultura, cidade/UF e safra com a tábua de risco climático do Zoneamento Agrícola de Risco Climático do MAPA, indicando a janela recomendada de plantio.
* **Atendimento Multicanal:** O assistente deixa de depender só do WhatsApp — a arquitetura de envio/entrega de mensagens (`ChannelSender`/`DeliveryManager`) agora suporta Telegram e Chat Web/PWA como canais adicionais.
* **Onboarding por Link Mágico:** Cadastro e login simplificados com vínculo de conta existente via código enviado por e-mail (OTP), sem precisar criar senha nem duplicar perfil.
* **Fila e Rate Limiting no Redis:** Novo limitador de taxa integrado ao Redis (com modo "degradar aberto" para não travar o atendimento se o Redis cair) e integração com RabbitMQ para desacoplar o processamento de mensagens.
* **Sincronização Offline:** Motor inicial de sincronização para produtores logados, preparando o app para uso em campo com conexão instável.

### 🛡 Segurança (Zero-Trust Hardening)
* **Fechamento de Brechas de Isolamento entre Contas (IDOR/RLS):** Corrigidas múltiplas falhas que, em cenários específicos, permitiam bypass de Row Level Security e vazamento de dados entre organizações/tenants — incluindo a view de conversas recentes, RPCs sem checagem de argumento e funções `SECURITY DEFINER` órfãs.
* **Validação de CPF/CNPJ:** O bot agora valida o dígito verificador antes de gravar CPF/CNPJ, rejeitando documentos inválidos na origem.
* **Sem Vazamento de Token em Log:** Corrigida uma falha que expunha o token de autenticação da Evolution API em texto plano nos logs.
* **Deduplicação de Mensagens:** Proteção contra reprocessamento do mesmo `msg_id` recebido mais de uma vez pelo webhook.

### 🛠 Infraestrutura e Deploy
* **Migração para VPS Própria:** Backend, frontend e serviços de suporte (RabbitMQ, banco local) migraram da Vercel/infraestrutura anterior para uma VPS dedicada (Hostinger), com hardening de rede e scripts de migração documentados.
* **Streaming e Auto-Recuperação:** As chamadas ao Gemini passaram a usar streaming com detecção de travamento por tempo até o primeiro token (TTFT); o self-heal de reconexão do WhatsApp deixou de rodar em modo simulado (dry-run) e agora reconecta de verdade em produção.
* **RAG Unificado:** Pipeline de ingestão de documentos consolidado em uma única tabela (`farm_documents`), com fallback de OCR para documentos sem texto extraível.

### 🐛 Correções de Bugs (Bug Fixes)
* **Onboarding:** Corrigido travamento em saudações iniciais e em fluxos de aprovação humana (HITL) sem cadastro prévio.
* **Registros Offline:** Corrigidos bugs de registro de limpeza/compostagem, cancelamento de limpeza, análise de solo com valor zero e retry de reconhecimento de voz (STT).
* **Compressão de Histórico:** Corrigida corrupção de histórico de conversa durante compressão assíncrona e status incorreto de job de ingestão de documentos.
* **Webhook:** O bot deixa de processar como mensagem de usuário os próprios eventos de status, grupo e eco enviados por ele mesmo.
* **Mapa:** Diversos ajustes de estabilidade — edição de talhão não recarrega mais a tela inteira, painel do talhão reposicionado e resumido no celular, e distinção entre permissão negada e falha de comunicação com o Earth Engine.

## [0.19.0] - 2026-08-24 - "Monitoramento 24h: agora sabemos na hora se algo sai do ar 📡"

Reforçamos os bastidores do assistente do WhatsApp para detectar e avisar a equipe imediatamente em caso de instabilidade — antes que o produtor precise perceber.

### ✨ Melhorias (Improvements)
* **Alerta Instantâneo:** A equipe técnica agora recebe um aviso automático assim que o assistente perde a conexão, permitindo uma resposta muito mais rápida a qualquer instabilidade.
* **Verificação de Saúde Contínua:** O sistema confirma periodicamente que está tudo funcionando normalmente, reduzindo o tempo que uma eventual falha passaria despercebida.

## [0.18.0] - 2026-07-21 - "O Novo Cérebro do PMO Bot: Multi-Agentes, Zero-Trust e Gestão Financeira 🌐"

Esta é uma das maiores atualizações já lançadas. Desde abril, focamos em reestruturar a arquitetura interna do PMO Bot para garantir mais resiliência, flexibilidade de provedores de IA e segurança absoluta nos dados (Zero-Trust). Além disso, o módulo financeiro recebeu sua expansão definitiva.

### ✨ Funcionalidades (Features)
* **LLM Agnóstico (Multi-Provedor):** Lançamento das Fases 1 e 2 do adaptador de LLM. O bot deixou de ser dependente exclusivo de um provedor e agora conta com uma *Factory* de provedores, incluindo suporte nativo a adaptadores compatíveis com OpenAI.
* **CFO Digital e Financeiro Fase 2:** Implementada a ferramenta standalone "CFO" baseada em IA para consultas interativas de saldo e relatórios. O painel financeiro agora possui tabela de transações em tempo real e sincronização de formulários de compras.
* **Fila de Mensagens Persistente & HITL:** Novo sistema de *Persistent Message Queue* integrado ao *Human-in-the-Loop* (HITL) workflow. Se a IA tiver dúvida crítica, a mensagem vai para uma fila de aprovação humana visível no novo *Queue Observability Dashboard*.
* **Monitoramento em Tempo Real:** Novo *Live Chat Monitor* e Painel de Limites de Segurança (Security Limits Dashboard) para controle de uso e quotas no frontend.
* **Avaliador RAG:** Adicionado o avaliador meta-rag *listwise* baseado no framework CMM, aumentando a precisão nas buscas no conhecimento agronômico.

### 🛡 Segurança e Confiabilidade (Zero-Trust Guardrails)
* **Deterministic Guardrails & LoopGuard:** A máquina de estados (FSM) agora conta com *fail-safes* globais para proteção contra loops infinitos e alucinações das ferramentas da IA.
* **Auditoria Determinística:** O banco de dados (Supabase) recebeu schemas específicos de auditoria com restrições severas de *Row Level Security* (RLS).
* **Tratamento de Falhas Parciais:** O bot agora suporta entidades pendentes (`PendingEntities`). Se uma operação em lote falhar no meio, ele salva o que conseguiu e pergunta sobre os dados restantes, sem perder o histórico (utilizando semáforos e `WaitGroup`).

### 🛠 Refatorações e Performance (Chores/Refactors)
* **Orquestração e Roteamento:** Extração do *RouterSystemPrompt* para JSON e refatoração completa das ferramentas MCP. O Roteador agora decide e delega para sub-agentes sem inflar o contexto global.
* **Frontend Resiliente:** Melhorias profundas na proteção de cliques em polígonos no mapa (UX guardrails) para evitar travamentos com dados espaciais corrompidos.
* **Banco de Dados:** Otimização de chaves estrangeiras no SQLite e *ON CONFLICT* seguras nas inserções para evitar duplicidades de eventos recebidos pela Evolution API.
* **Testes Extensivos:** Cobertura de testes e2e de multimodalidade (Compliance Multimodality Suite) abrangendo cenários críticos e *Zero-Trust*.

## [0.17.0] - 2026-04-14 - "Integridade de Dados e Feedback IA 🛡️"

### 🛠 Correções de Bugs (Bug Fixes)
* **Backend (pmo-bot-go):** Solucionada falha silenciosa de persistência em fazendas convencionais. O sistema agora converte corretamente `pmo_id: 0` para `NULL` antes de enviar ao Supabase, evitando violações de chave estrangeira.
* **Telemetria e Treinamento:** Restaurado o fluxo de logs para o Dashboard de Treinamento. Interações agênticas (RAG/Dúvidas) agora são registradas com extrações sintéticas enriquecidas com o `trace` de execução para facilitar auditorias técnicas.
* **Prompts (IA):** Atualizado o `OUTPUT_FORMAT_SCHEMA` nos prompts de sistema para eliminar mensagens de "falso positivo". O bot agora aguarda a confirmação real da ferramenta antes de exibir emojis de sucesso.

## [0.16.0] - 2026-04-09 - "Resiliência e IA Multiprovedor 🧬"

### ✨ Funcionalidades (Features)
* **Backend (pmo-bot-go):** Implementação de arquitetura de LLM agnóstica com suporte a fallback automático para OpenRouter/OpenAI em caso de falha no provedor principal (Gemini).
* **Orquestração:** Novo `ExecuteAgenticLoop` resiliente com suporte a injeção de Reasoning Tokens e histórico de conversa comum entre provedores.

### 🛠 Refatorações e Performance (Chores/Refactors)
* **LLM:** Introdução de `FerramentaAgnostica` e adapters dedicados para cada provedor, desacoplando o negócio dos SDKs proprietários.
* **Estado:** Limpeza de handlers redundantes e centralização da lógica de decisão no Orquestrador.

## [0.15.0] - 2026-04-08 - "Blindagem de Tipos e Evolução do Cérebro IA 🧠"

## [0.14.0] - 2026-04-04 - "A Era da Gestão Analítica e Consultoria IA 📈"

### ✨ Funcionalidades (Features)
* **Marketplace B2B2C:** Implementação do Mural de Demandas para Produtores e Torre de Controle para Gestores de Cooperativas.
* **Dashboard Financeiro:** Lançamento do motor de visualização de performance (DRE, Lucro/Prejuízo por Talhão).
* **Rastreabilidade Pública:** Adicionada rota pública (Mobile-First) acessível via QR Code para o consumidor final (em conformidade com INC 02/2018).

### 🛠 Refatorações e Performance (Chores/Refactors)
* **Frontend (React):** Modularização completa do `ManualRecordDialog` em sub-formulários independentes, resolvendo gargalos de renderização e facilitando manutenção futura (resolução de `DEBT-01`).
* **Backend (Go/Gemini):** Refatoração estrita do mapeamento de JSON Schema do Gemini (Function Calling) com conversão recursiva e injeção dummy, solucionando definitivamente falhas persistentes de `googleapi: Error 400`. Implementado bypass inteligente do SDK ChatSession para ferramentas MCP visando estabilidade térmica.
* **Banco de Dados (Supabase/SQL):** Otimizações ativas de consulta por meio da criação de índices otimizados (GIN/B-Tree) para buscas textuais e relacionamentos de integridade, além de blindagem de RLS para painéis administrativos B2B. Implementação dos novos procedimentos RPC do Engine Agronômico de NPK.

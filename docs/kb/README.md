---
type: overview
---
# Dispeak

## O que é

O Dispeak é uma sala privada para um grupo pequeno de amigos assistir algo junto: conversam por voz, escrevem no chat, transmitem a tela ou a webcam, tocam um vídeo sincronizado para todos e votam para pausar. Está em beta privado: a primeira conta criada vira administradora e as seguintes esperam aprovação. Fora da chamada, o app funciona como uma comunidade: servidores com canais de texto e de voz, cargos, convites, amigos, conversas diretas e chamada privada entre duas pessoas.

Os grandes processos são: entrar no sistema (cadastro com aprovação, login, recuperação de senha); organizar a comunidade (criar servidor, convidar, criar canais, dar cargos); conversar (mensagens em canal ou diretas, com anexos, reações e menções); estar em chamada (voz, presença de quem está falando, transmissão de tela e webcam); e assistir junto (player sincronizado, YouTube e o catálogo integrado). A regra que atravessa tudo: **a mídia ao vivo (microfone, webcam, tela) nunca passa pelo servidor do Dispeak**. O backend guarda contas, salas e chat e só faz a troca de mensagens que conecta os participantes entre si ([ADR 0001](https://github.com/albistraction/dispeak/blob/main/docs/adr/0001-audio-fora-da-chamada.md), [ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md)).

## Módulos

| Módulo | O que faz | Documento |
|---|---|---|
| Contas e acesso | Cadastro com aprovação, login, sessão, senha, perfil, painel do administrador e status de presença | [contas](modules/contas.md) |
| Comunidades | Servidores, canais de texto e voz, convites, membros e cargos | [comunidades](modules/comunidades.md) |
| Chat | Mensagens em canal e diretas, edição, resposta, anexos, reações, menções e figurinhas | [chat](modules/chat.md) |
| Social | Amizades, conversas diretas e chamada privada entre duas pessoas | [social](modules/social.md) |
| Voz | Chamada de voz em malha P2P, sinalização, presença de voz, supressão de ruído e reconexão | [voz](modules/voz.md) |
| Transmissão | Tela e webcam pelo SFU da Cloudflare (cifradas ponta a ponta), quem está assistindo e relatório automático de qualidade | [transmissao](modules/transmissao.md) |
| Assistir junto | Player sincronizado (arquivo, YouTube), catálogo FilmesJr e votação de pausa | [assistir-junto](modules/assistir-junto.md) |
| Mídia e anexos | Upload ao R2, proxy de mídia, busca de GIF e YouTube, soundboard | [midia](modules/midia.md) |
| Desktop | Apps nativos de Windows (WPF + WebView2) e Linux (Rust + Chromium), captura nativa e atualização | [desktop](modules/desktop.md) |
| Plataforma | Servidor da página, configuração em runtime, segurança (CSP), canal de tempo real do workspace, preferências locais, relato de bug | [plataforma](modules/plataforma.md) |

## Fluxos principais

O levantamento completo (42 fluxos, com pontos de entrada e prioridade) está no [inventário de fluxos](_inventario.md). Documentados de ponta a ponta:

| Fluxo | Módulo |
|---|---|
| [Abrir o app](flows/abrir-o-app.md) | plataforma |
| [Cadastro e aprovação da conta](flows/cadastro-e-aprovacao.md) | contas |
| [Login, sessão e saída](flows/login-e-sessao.md) | contas |
| [Recuperação de senha](flows/recuperacao-de-senha.md) | contas |
| [Convite e entrada no servidor](flows/convite-e-entrada-no-servidor.md) | comunidades |
| [Enviar mensagem](flows/enviar-mensagem.md) | chat |
| [Enviar arquivo ao R2](flows/enviar-arquivo-ao-r2.md) | mídia |
| [Canal de tempo real do workspace](flows/canal-de-tempo-real-do-workspace.md) | plataforma |
| [Entrar na chamada e conectar a voz](flows/entrar-na-chamada-de-voz.md) | voz |
| [Reconexão da chamada e reinício do backend](flows/reconexao-da-chamada.md) | voz |
| [Chamada privada](flows/chamada-privada.md) | social |
| [Compartilhar a tela ou a webcam e assistir](flows/compartilhar-e-assistir-transmissao.md) | transmissão |
| [Relatório automático de problema](flows/relatorio-automatico-de-qualidade.md) | transmissão |
| [Sessão sincronizada de vídeo](flows/sessao-sincronizada-de-video.md) | assistir junto |

Decisões registradas: [mídia ao vivo fora do backend](decisions/midia-ao-vivo-fora-do-backend.md), [configuração de conexão em runtime](decisions/configuracao-de-conexao-em-runtime.md), [relatório automático como única telemetria](decisions/relatorio-automatico-como-unica-telemetria.md).

### Pendentes

Os fluxos de prioridade média e baixa do [inventário](_inventario.md) ainda não têm documento próprio. Entre eles:
- criar servidor;
- canais;
- cargos;
- sair do servidor;
- editar, responder e reagir a mensagens;
- notificações de menção;
- amizade;
- conversa direta;
- presença;
- supressão de ruído;
- recuperação da transmissão;
- prioridade da voz;
- catálogo FilmesJr;
- votação de pausa;
- proxy de mídia;
- GIFs;
- soundboard;
- app desktop (instalação, captura nativa, Linux);
- reportar bug;
- subida do backend;
- preferências do aparelho.

A coluna "Doc" do inventário mostra o que já está coberto.

## Como é construído

<!-- kb:audience technical -->

```mermaid
flowchart LR
  B[Navegador / app desktop] -- HTTPS + WebSocket --> API[Backend ASP.NET Core]
  API --> PG[(PostgreSQL 17)]
  API --> R2[(Cloudflare R2)]
  B <-- voz e webcam P2P --> P[Outros participantes]
  B -- tela e webcam cifradas --> SFU[Cloudflare Realtime SFU] --> P
  B -. página .-> FE[Servidor do frontend - vinext]
```

- **Frontend:** React 19 + vinext (Vite + React Server Components) + Tailwind 4. O `CLAUDE.md` diz que é publicado como Cloudflare Worker; o código e o ADR 0002 indicam `vinext start` no Railway (ver Perguntas em aberto). A URL do backend é lida em runtime ([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md)).
- **Backend:** ASP.NET Core 10 minimal API (namespace legado `Circulo.Api`), SQL cru com Npgsql, sem ORM. Faz a sinalização WebRTC por WebSocket sem gravar SDP nem ICE.
- **Banco:** PostgreSQL 17. O schema é criado por código na subida do backend, em `AppDatabase.InitializeAsync` (`backend/Data/Database.cs`), com comandos `IF NOT EXISTS` só acrescentados ao fim — não há pasta de migrations. Mapa tabela por tabela: [banco principal](database/principal/README.md).
- **Mídia:** voz em malha WebRTC P2P (STUN + TURN temporário da Cloudflare); tela e webcam pelo Cloudflare Realtime SFU com simulcast e quadros cifrados no navegador, com fallback P2P ([ADR 0003](https://github.com/albistraction/dispeak/blob/main/docs/adr/0003-simulcast-e-webcam-pelo-sfu.md), [ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md)).
- **Integrações externas:** Cloudflare (R2, TURN, Realtime SFU), Resend (e-mail), Giphy, YouTube Data API, catálogo FilmesJr, Redis/Valkey opcional com mais de uma réplica, feed Velopack para o desktop.
- **Desktop:** Windows em WPF + WebView2 com captura nativa ([ADR 0005](https://github.com/albistraction/dispeak/blob/main/docs/adr/0005-codificacao-nativa-da-tela-no-desktop.md)); Linux em Rust sobre Chromium ([ADR 0007](https://github.com/albistraction/dispeak/blob/main/docs/adr/0007-desktop-linux-em-rust.md)).

Diagramas detalhados: [docs/diagrams](https://github.com/albistraction/dispeak/blob/main/docs/diagrams/README.md).

## Por onde começar

<!-- kb:audience technical -->

- **Para entender o produto:** leia [Abrir o app](flows/abrir-o-app.md), [Entrar na chamada](flows/entrar-na-chamada-de-voz.md) e [Compartilhar e assistir](flows/compartilhar-e-assistir-transmissao.md), nessa ordem; os termos estão no [glossário](glossary.md). A lista de todos os documentos, com o resumo de cada um, está no [INDEX.md](INDEX.md).
- **Rodar:** `docker compose up --build` (stack completa) ou `npm run setup && npm run dev` (frontend em :3000) mais `dotnet run --project backend` (:8080). Detalhes no [README do repositório](https://github.com/albistraction/dispeak/blob/main/README.md).
- **Validar:** `npm run lint`, `npm test`, `npm run test:backend`. O baseline é verde.
- **Onde ficam as coisas:** `frontend/` (app, Worker, configs), `backend/` (API, sinalização, banco), `desktop/` e `desktop-linux/` (apps nativos), `tests/` (testes de todas as partes), `docs/` (esta base e a documentação técnica).
- **Documentação que já existia** (técnica, voltada a quem mexe no código):
  - [CLAUDE.md](https://github.com/albistraction/dispeak/blob/main/CLAUDE.md) — índice e regras não negociáveis
  - [Índice de módulos](https://github.com/albistraction/dispeak/blob/main/docs/modules/index.md) e [docs/agent-index](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/README.md) — arquivos, rotas e eventos por módulo
  - [Regras com ID](https://github.com/albistraction/dispeak/blob/main/docs/architecture/rules.md) e [estado atual](https://github.com/albistraction/dispeak/blob/main/docs/architecture/current-state.md)
  - [Decisões de arquitetura (ADRs)](https://github.com/albistraction/dispeak/blob/main/docs/adr/README.md)
  - [Guia de transmissão](https://github.com/albistraction/dispeak/blob/main/docs/transmissao.md)
  - [Desktop Windows](https://github.com/albistraction/dispeak/blob/main/desktop/README.md) e [Desktop Linux](https://github.com/albistraction/dispeak/blob/main/desktop-linux/README.md)
- **Divergências achadas na documentação existente** (o código vence):
  - `docs/agent-index/database.md` diz que `sessions` não tem limpeza automática, mas `SessionCleanupService` apaga as vencidas a cada hora.
  - `docs/agent-index/glossary.md` ainda descreve o SFU como "não implementado" e um visual retrô substituído pelo Tailwind (ver o [glossário](glossary.md)).
- **Convenções:** UI em pt-BR acentuado e identificadores em inglês; estilo em Tailwind no JSX; nenhum parâmetro de conexão fixo no frontend; mudança de schema só acrescentando comandos ao fim da lista.

## Perguntas em aberto

- **O mapa do banco não foi conferido contra um banco real.** O schema em [database/principal](database/principal/README.md) foi extraído dos comandos de `AppDatabase.InitializeAsync` (`backend/Data/Database.cs`) aplicados em ordem, não lido de um PostgreSQL rodando. Não havia Postgres, Docker nem `pg_dump` na máquina deste levantamento, então o `kb compare` contra o DDL real não rodou. Para conferir: subir o backend contra um banco vazio, gerar `pg_dump --schema-only` e rodar `sisflow-agent kb compare .sisflow/kb/schema/principal.json <ddl.sql>`.
- **Domínios que só a aplicação garante.** `users.presence_status`, `media_kind` das mensagens e `stream_quality_reports.kind` não têm CHECK no banco; os valores documentados vêm da validação no backend (`ProfileEndpoints.cs:43`, `EndpointSupport.cs:31`, `QualityReportRules.cs:30`). Um valor gravado por outro caminho não seria barrado pelo banco.
- **`room_id` sem chave estrangeira.** Em `filmesjr_progress` e `stream_quality_reports`, `room_id` pode ser um canal de voz ou uma conversa direta, por isso o banco não liga a coluna a nenhuma tabela (comentário em `backend/Data/Database.cs:333`). Linhas de uma sala apagada ficam órfãs; não achei limpeza para elas.
- **Onde o frontend roda?** O `CLAUDE.md` diz Cloudflare Worker; `frontend/worker/index.ts` diz que roda em `vinext start` e `frontend/worker/version.ts` lê o commit do Railway. Ver [abrir o app](flows/abrir-o-app.md).
- As perguntas de cada fluxo ficam no fim do próprio documento de fluxo.

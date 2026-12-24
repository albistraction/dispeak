<!-- Contrato: mudou rota, variável de ambiente, serviço ou topologia de mídia? Atualize este README e docs/ no mesmo commit. -->

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/public/concord-mark-dark.png" />
  <img src="frontend/public/concord-mark.png" alt="Dispeak" width="168" />
</picture>

# Dispeak

Crie salas, reúna seus amigos e converse por voz enquanto assistem juntos. Um espaço privado para compartilhar conteúdo e aproveitar o tempo em grupo.

**Em beta privado** · Frontend em [React 19](https://react.dev) · Backend em [ASP.NET Core 10](https://dotnet.microsoft.com) · Cliente Windows nativo

[![React](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)](https://react.dev)
[![.NET](https://img.shields.io/badge/.NET-10-512bd4?logo=dotnet&logoColor=white)](https://dotnet.microsoft.com)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)

[![WebRTC](https://img.shields.io/badge/Voz-WebRTC_P2P-5a6b4d)](docs/agent-index/media-and-webrtc.md)
[![Cloudflare](https://img.shields.io/badge/Tela-Cloudflare_Realtime-f38020?logo=cloudflare&logoColor=white)](docs/agent-index/media-and-webrtc.md)
[![Windows](https://img.shields.io/badge/Desktop-Windows_10%2B-0078d4?logo=windows&logoColor=white)](desktop/README.md)

**[Arquitetura](docs/diagrams/README.md)** · **[Regras](docs/architecture/rules.md)** · **[Decisões](docs/adr/README.md)** · **[Desktop](desktop/README.md)** · **[Módulos](docs/modules/index.md)**

</div>

---

## Visão geral

O Dispeak junta numa só sala o que um grupo de amigos usa para assistir algo junto: voz, chat, transmissão de tela, player sincronizado e votação para pausar. Servidores, canais de texto e de voz, amigos, conversas privadas e cargos ficam no mesmo lugar.

O que o torna diferente:

- **A mídia ao vivo nunca passa pelo backend.** Voz e webcam vão em malha WebRTC P2P; a tela vai pelo SFU da Cloudflare (com fallback P2P). O backend só guarda contas, salas e chat e faz a sinalização.
- **O microfone é tratado no navegador.** Supressão de ruído escolhível (RNNoise, GTCRN, Speex, gate próprio ou a do navegador) em AudioWorklet, trocada ao vivo sem cortar a voz e medida por uma bancada reprodutível (`npm run voice-bench`).
- **Assistir junto de verdade.** Player sincronizado para URL direta de mídia, YouTube embutido e catálogo integrado: cada pessoa carrega a mídia da origem e todos ficam no mesmo ponto. Cada um controla o próprio volume (inclusive no YouTube de quem não conduz), e o catálogo continua do episódio e do minuto em que a sala parou.
- **Várias transmissões ao mesmo tempo.** Duas ou mais telas tocam lado a lado na grade (com "Só transmissões", só elas aparecem e você escolhe quais ver), cada uma com o próprio volume (alto-falante com slider sobre a tela e menu no botão direito) e um controlador só; qualquer uma abre em outra janela (arraste para outro monitor e deixe em tela cheia lá, também no app desktop), e tela cheia é sempre só do player. Fora da sala de voz, o que você assiste continua num miniplayer arrastável.
- **A voz tem prioridade.** Se o ping da voz sobe, o bitrate da tela recua em degraus e volta devagar — nunca resolução nem fps.
- **Transmissão ruim vira relatório sozinha.** Quando a tela compartilhada trava de verdade (perda, retransmissão, encoder sem banda — tela parada não conta), cerca de 3 minutos de estatísticas técnicas de quem assiste e de quem transmite vão por e-mail ao dono, com um aviso discreto, no máximo um por transmissão e cinco por dia. Nunca imagem, som ou endereço de rede; dá para desligar em Configurações → Voz e vídeo ([ADR 0006](docs/adr/0006-relatorio-automatico-de-qualidade.md)).
- **Ninguém cai em silêncio.** O estado da conexão está sempre à vista ("Reconectando…", "Conexão instável") e a reconexão continua sozinha; uma transmissão que cai é republicada ou encerrada com aviso.
- **Quem está assistindo.** Na tela compartilhada aparecem um olho e o número de pessoas assistindo; passar o mouse ou clicar mostra quem são, para quem transmite e para quem assiste, e quem transmite ouve um toque quando alguém abre a tela.
- **Chat que acompanha a conversa.** Conversas diretas sobem para o topo a cada mensagem nova; imagens coladas com Ctrl+V (ou arrastadas) entram com prévia acima do campo antes de enviar; texto longo demais vira um `mensagem.txt` com prévia e download; a coluna de mensagens encolhe com a janela sem rolagem para o lado. Dá para abrir mensagens antigas e apagar as suas (o dono do servidor apaga qualquer uma nas salas dele).
- **Servidor nas mãos de quem cuida dele.** Renomear salas e remover pessoas; quem sai perde o acesso na hora e pode voltar com um convite novo.
- **Sons próprios e discretos.** Toques curtos sintetizados no navegador (sem arquivo de áudio) para mensagem, mensagem direta, menção, entrar e sair da voz, microfone, som, transmissão, quem começa a assistir e chamada que conecta ou cai — cada um com o próprio liga/desliga em Configurações → Notificações.
- **Captura nativa no Windows.** O app desktop isola o áudio de um único jogo (WASAPI por processo) e a janela (Windows Graphics Capture), coisa que nenhum navegador faz de forma confiável.
- **Configurações que ficam no aparelho.** Tema claro/escuro/sistema, mensagens compactas, tamanho da fonte do chat, relógio de 12/24 h, reduzir movimento, GIFs e figurinhas parados até o hover, notificações do sistema, cada som com o próprio interruptor, atalhos de teclado (Ctrl+Alt+M/D), aviso de digitação opcional e modo desenvolvedor — tudo no navegador, sem ir para o servidor.

## Começando

### Com Docker

```bash
docker compose up --build
```

Abra `http://localhost:3000`. A primeira conta criada vira administradora; as seguintes ficam pendentes até a aprovação pelo painel (ou por e-mail, se `RESEND_API_KEY` estiver configurada).

### Sem Docker

Requer Node.js 22.18+, .NET 10 e PostgreSQL 17.

```bash
npm run setup                  # instala as dependências do frontend (frontend/)
npm run dev                    # frontend em http://localhost:3000
```

Em outro terminal, com as variáveis de [`backend/.env.example`](backend/.env.example) no ambiente:

```bash
dotnet run --project backend   # backend em http://localhost:8080
```

### Validar

```bash
npm run lint                   # eslint
npm test                       # build + node --test (inclui governança)
npm run test:backend           # xUnit do backend
dotnet test desktop/Concord.Desktop.Tests   # desktop, só Windows
```

> O baseline é verde: 0 erros de lint e todos os testes passando. Qualquer falha é nova.

## Componentes

| Componente | Tecnologia                                                     | Documentação                                                                   |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Frontend   | React 19, vinext (Vite + RSC), Tailwind 4, Worker              | [`docs/agent-index/frontend.md`](docs/agent-index/frontend.md)                 |
| Backend    | ASP.NET Core 10 minimal API, Npgsql, WebSocket de sinalização  | [`docs/agent-index/backend.md`](docs/agent-index/backend.md)                   |
| Banco      | PostgreSQL 17, schema append-only, sem ORM                     | [`docs/agent-index/database.md`](docs/agent-index/database.md)                 |
| Mídia      | WebRTC P2P (voz/webcam), Cloudflare Realtime SFU (tela), TURN  | [`docs/agent-index/media-and-webrtc.md`](docs/agent-index/media-and-webrtc.md) |
| Desktop    | WPF + WebView2, WASAPI, Windows Graphics Capture, Velopack     | [`desktop/README.md`](desktop/README.md)                                       |

## Princípios

- **Mídia ao vivo fora do servidor.** Microfone, webcam, tela e áudio da tela nunca são vistos nem persistidos pelo backend. Só anexos publicados (imagem, GIF, figurinha, nota de voz, `mensagem.txt`) e sons do soundboard passam por ele, rumo ao R2 ([ADR 0001](docs/adr/0001-audio-fora-da-chamada.md)).
- **Conexão é configuração de runtime.** Nenhuma URL de backend, STUN/TURN ou ticket fica no bundle: o frontend lê `API_URL` a cada requisição e o desktop pergunta ao frontend ([ADR 0002](docs/adr/0002-configuracao-de-conexao-em-runtime.md)).
- **Desempenho se corrige na causa.** Encoder por hardware, codec, bug — nunca baixando resolução, fps ou bitrate.
- **Sem DRM contornado, sem analytics, sem dependência supérflua.** A única exceção é o relatório automático de transmissão ruim (e, desde 2026-11-12, de transmissão de tela que não abriu ao clicar em Assistir): só estatística técnica, com aviso e opção de desligar ([ADR 0006](docs/adr/0006-relatorio-automatico-de-qualidade.md)).
- **Implementação própria.** Ícones Remix Icon, tokens e tema claro/escuro do projeto; nenhum código, asset, fonte ou cor de marca de terceiros.

## Arquitetura

```mermaid
flowchart LR
  B[Navegador / Desktop] -- HTTPS + WebSocket --> API[Backend .NET]
  API --> PG[(PostgreSQL)]
  API --> R2[(Cloudflare R2)]
  B <-- voz e webcam P2P --> P[Outros participantes]
  B -- tela --> SFU[Cloudflare Realtime SFU] --> P
  B -. página .-> FE[Frontend Worker]
```

### Frontend

Servido por `vinext start` como um Worker. A CSP, os cabeçalhos de segurança e a configuração de conexão saem do ambiente **a cada requisição**: `API_URL` e `MEDIA_CDN_URL` chegam ao navegador numa `<meta>` e a origem `wss:` da CSP é montada da própria `API_URL`. Trocar o domínio do backend é só reiniciar o serviço.

### Backend

API minimal em ASP.NET Core com Npgsql direto. Senhas com PBKDF2-SHA256, sessão em cookie `HttpOnly` e rate limit nas rotas de credencial. A sinalização WebRTC vai por WebSocket e nunca grava SDP nem ICE no banco; com mais de uma réplica, Redis/Valkey guarda só o plano de controle (`REDIS_URL`).

### Mídia

Voz e webcam em malha P2P com STUN e TURN temporário da Cloudflare, Opus em banda cheia com FEC e RED. A tela sobe uma única vez ao SFU, seja qual for o número de espectadores, e cai para P2P se o SFU não estiver configurado. O upload da tela respeita um orçamento dividido entre os participantes.

### Desktop

Casca WPF em volta da mesma página publicada, num WebView2. Sem internet (ou com o servidor fora), a tela de início e a janela mostram o motivo e tentam de novo sozinhas, em vez da página de erro do navegador. A captura nativa vira `MediaStreamTrack` real por memória compartilhada, sem base64. A interface atualiza sozinha com o deploy do frontend; o executável atualiza pelo Velopack a partir do manifesto do backend.

## Deploy

Railway com um PostgreSQL e dois serviços ligados ao mesmo repositório.

| Serviço  | Root Directory | Build                                         | Saúde     |
| -------- | -------------- | --------------------------------------------- | --------- |
| backend  | `/backend`     | `backend/railway.toml` + `backend/Dockerfile` | `/health` |
| frontend | `/`            | `railway.toml` + `frontend/Dockerfile`        | `/`       |

**Frontend** (lidas em runtime, sem rebuild):

| Variável        | Valor                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| `API_URL`       | `https://${{backend.RAILWAY_PUBLIC_DOMAIN}}` (com o nome do seu serviço) |
| `MEDIA_CDN_URL` | o mesmo valor de `CLOUDFLARE_R2_PUBLIC_URL`                            |

**Backend** (todas só no backend, nunca com prefixo `NEXT_PUBLIC_`):

| Variável | Para quê |
| --- | --- |
| `DATABASE_URL` | referência ao PostgreSQL |
| `FRONTEND_URL`, `PUBLIC_API_URL` | domínios HTTPS públicos, sem barra final (o cookie exige a origem exata) |
| `RESEND_API_KEY`, `EMAIL_FROM`, `BUG_REPORT_EMAIL` | e-mail de aprovação e do botão "Reportar um bug" (opcionais) |
| `QUALITY_REPORT_EMAIL` | caixa do relatório automático de transmissão ruim (opcional; vazia = `BUG_REPORT_EMAIL`; sem nenhuma, os relatórios esperam no banco) |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_API_TOKEN`, `CLOUDFLARE_TURN_TTL_SECONDS` | TURN temporário; sem eles, só STUN/P2P |
| `ICE_STUN_URLS` | STUN entregue ao navegador (padrão: Cloudflare, com Google de reserva) |
| `CLOUDFLARE_SFU_APP_ID`, `CLOUDFLARE_SFU_APP_SECRET` | SFU da tela; sem eles, a tela vai por P2P |
| `CLOUDFLARE_R2_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_PUBLIC_URL` | anexos e figurinhas no R2, com token limitado ao bucket |
| `GIPHY_API_KEY`, `YOUTUBE_API_KEY` | busca de GIFs e de vídeos (opcionais; sem elas, a busca avisa e o resto funciona) |
| `FILMESJR_API_URL`, `FILMESJR_EMAIL`, `FILMESJR_PASSWORD` | catálogo integrado ao player; o token fica só no backend |
| `REDIS_URL`, `REDIS_REQUIRED` | só com mais de uma réplica |
| `DESKTOP_FEED_URL` | feed do Velopack para atualizar o app desktop |

Detalhes, o R2 passo a passo e o pipeline do desktop estão em [`docs/agent-index/deployment.md`](docs/agent-index/deployment.md).

## Estrutura do projeto

| Pasta       | Conteúdo                                                                      |
| ----------- | ----------------------------------------------------------------------------- |
| `frontend/` | app React (`app/`), Worker (`worker/`), assets públicos, configs e Dockerfile |
| `backend/`  | API ASP.NET Core, sinalização, acesso ao banco e Dockerfile                   |
| `desktop/`  | cliente Windows (WPF + WebView2) e seus testes                                |
| `tests/`    | testes `node --test` do frontend e de contrato; `tests/backend/` em xUnit     |
| `docs/`     | catálogo de módulos, regras, ADRs e diagramas                                 |
| `tools/`    | verificação de governança (links, catálogo, regras automáticas)               |

## Limites

- **DRM:** serviços de streaming protegidos podem gerar tela preta ou cortar o áudio capturado. O projeto não contorna DRM.
- **Escala:** a voz é malha P2P, pensada para grupos pequenos; o upload cresce a cada pessoa.
- **Privacidade:** WebRTC é criptografado, mas na voz P2P os participantes podem ver o IP uns dos outros. P2P não é anonimato.
- **HTTPS:** microfone e tela exigem HTTPS fora de `localhost`.
- **Desktop:** áudio por processo exige Windows 10 build 20348+. Jogos com tela cheia exclusiva ou anti-cheat que bloqueiam a captura não são contornados.

## Contribuindo

Comece pelo [`CLAUDE.md`](CLAUDE.md), que indexa onde está cada coisa, e pelas [regras com ID](docs/architecture/rules.md). Mudança estrutural (rota, tabela, módulo, variável de ambiente) atualiza o catálogo em [`docs/agent-index/`](docs/agent-index/README.md) no mesmo commit; mudança de fronteira ou de topologia de mídia começa por um [ADR](docs/adr/README.md).

## Licença

Projeto privado. Todos os direitos reservados.

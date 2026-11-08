# WebParty — análise sistêmica e plano de implementação

**Status:** **parado.** Em espera pela definição do alvo (§2.1).
O objetivo de "transmissão única para todos" migrou para o plano ativo
[`transmissao-unica-sfu.md`](transmissao-unica-sfu.md), que o resolve sem
navegador no servidor. Este documento segue válido para o caso de um alvo
próprio (Jellyfin/Emby/Plex) — e depende do SFU daquele plano.
**Data:** 2026-08-23

---

## 1. O que é a WebParty

Hoje o Dispeak só sabe repassar a **tela de um participante**: alguém abre o site
de streaming no próprio navegador, dá `getDisplayMedia` e vira a fonte da malha
WebRTC. Isso obriga uma pessoa a estar presente, a ter banda de upload e a manter
a aba aberta.

A WebParty inverte isso: **o servidor abre a URL num navegador dele**, renderiza,
captura vídeo + áudio e transmite para todos os participantes da sala. Ninguém
precisa compartilhar tela; a sessão sobrevive a quem entra e sai; o áudio e o
vídeo chegam iguais para todo mundo, o que resolve de graça a sincronização.

---

## 2. Dois bloqueadores a resolver antes da primeira linha de código

### 2.1 Alvo informado — `play.juniorbelem.com` — em espera

**Alvo proposto:** `https://play.juniorbelem.com/grupo/Filmes/40`, com pedido de
que o servidor **faça login** no site e retransmita para a sala.

Inspeção rasa: a página devolve só uma casca de SPA com a marca **"FILMES-JR"**.
O domínio pessoal, a marca e a estrutura de catálogo `/grupo/Filmes/{id}` são o
formato típico de **painel de IPTV de revenda**. Não é prova, mas é o que os
sinais indicam.

Enquanto for esse o alvo, **a Fase 1 não avança**, por dois motivos somados:

1. **A fonte aparenta ser um serviço de IPTV não licenciado.** Guardar credencial
   dele no servidor e distribuir o conteúdo para N pessoas é montar um nó de
   redistribuição, não uma sala de watch party.
2. **Mesmo com fonte legítima, o login no servidor quebra a promessa do
   `README.md`** ("a senha … continua somente no site oficial") e cria um cofre de
   credencial de terceiro dentro do Dispeak (§8.3).

**O que destrava:** se o alvo for um serviço que você **contrata legalmente e cujo
ToS permite a retransmissão**, ou — o caso mais provável de destravar de verdade —
um **servidor de mídia próprio** (Jellyfin, Emby, Plex, acervo seu auto-hospedado),
o plano abaixo vale integralmente e a Fase 0 roda direto. É só trocar o alvo e a
allowlist.

**O que já funciona hoje para esse site, sem construir nada:** ele não usa DRM,
então o **compartilhamento de tela que o Dispeak já tem funciona nele**. A ressalva
de tela preta do `README.md` vale para Paramount+/Netflix, não para um player HTML5
aberto. O custo é o de sempre: uma pessoa precisa hospedar a aba.

### 2.2 DRM e termos de uso — o ponto que decide a viabilidade

Você descreveu o alvo como "um site de streaming". Vale ser direto sobre o que
acontece em cada caso, porque isso decide se o projeto é viável ou não:

| Tipo de alvo | Funciona no navegador servidor? |
|---|---|
| Player HTML5 aberto, HLS/DASH sem criptografia (canais abertos, feeds públicos, YouTube/Twitch embed, conteúdo próprio) | **Sim.** É o caso normal e é o que este plano cobre. |
| Serviço comercial com **Widevine/PlayReady/FairPlay** (Paramount+, Netflix, Prime, Disney+, HBO Max…) | **Não.** Chromium headless não traz CDM; com CDM só há Widevine L3, os provedores bloqueiam datacenter/VM, e retransmitir a saída decodificada para várias pessoas é exatamente o que o DRM existe para impedir. Além disso, viola o ToS de qualquer um deles. |

**Eu não vou projetar nem implementar contorno de DRM.** É a mesma linha que o
`README.md` já traça hoje ("O projeto não contorna DRM"), e ela continua valendo.

Isso não mata a feature — só define o escopo real. A WebParty é genuinamente útil
para: canais e feeds abertos, transmissões ao vivo públicas, YouTube/Twitch,
conteúdo próprio, e co-browsing em geral (ver algo junto, seguir um tutorial,
acompanhar um placar). Se a sua URL cair na segunda linha da tabela, o caminho
honesto continua sendo o que já existe: **um participante compartilha a própria
tela**, com a limitação de tela preta que o README já documenta.

**Ação:** me mande a URL e eu digo em qual linha ela cai antes de qualquer outra coisa.

---

## 3. Opções de arquitetura avaliadas

| # | Abordagem | Latência | Custo/sala | Interativo? | Mudança no cliente | Veredito |
|---|---|---|---|---|---|---|
| A | `<iframe>` da URL no cliente, sincronizado por datachannel | ~0 | zero | sim | pequena | ❌ Inviável: `X-Frame-Options`/CSP dos sites bloqueiam; a CSP do próprio Dispeak tem `frame-src 'none'`; e não resolve login nem playback sincronizado de verdade |
| B | Chromium no servidor → **ffmpeg → HLS/LL-HLS** | 3–10 s (LL-HLS ~2 s) | baixo | não | média (`<video>` + hls.js) | ⚠️ Simples e escalável, mas a latência briga com a voz ao vivo e com a votação de pausa |
| C | Chromium no servidor → **entra na malha WebRTC existente como mais um par** | 150–400 ms | alto (N encodes) | sim | **quase nenhuma** | ✅ **Melhor MVP.** Reaproveita sinalização, tickets, presença, datachannel e o player que já existem |
| D | Chromium no servidor → **SFU** (LiveKit / mediasoup) | 200–500 ms | médio (1 encode) | sim | média | ✅ **Destino final.** Necessário para escalar e para 1080p estável |

**Por que C primeiro:** o `room-client.tsx` já sabe receber trilhas de vídeo+áudio
de um par e mostrá-las no `.retro-player`. Um "par robô" que entra pela mesma
`/ws/voice/{channelId}` com um ticket normal aparece para o cliente como qualquer
outro participante transmitindo tela. O MVP inteiro cabe fora do cliente.

**Por que D depois:** na malha, o servidor codifica o vídeo **uma vez por
participante**. Com 4 pessoas em 1080p30 isso é proibitivo. O SFU codifica uma vez
e replica pacotes — é a diferença entre 4 vCPU e 1 vCPU por sala.

---

## 4. Arquitetura recomendada

### 4.1 Fase 1 — MVP "par robô" na malha existente

```
                       ┌──────────────────────────────────────────┐
                       │ Serviço webparty (Node + TS) — NOVO      │
                       │  ┌────────────────────────────────────┐  │
  POST /api/party ───► │  │ Xvfb :99  +  Chromium (Playwright) │  │
  { url }              │  │ PulseAudio (sink virtual)          │  │
        │              │  └──────────────┬─────────────────────┘  │
        │              │                 │ captura V+A            │
        ▼              │        ┌────────▼────────┐               │
┌───────────────┐      │        │ werift (WebRTC) │               │
│ Backend .NET  │─────►│        └────────┬────────┘               │
│ orquestra +   │ HTTP └─────────────────┼────────────────────────┘
│ emite ticket  │                        │
└───────┬───────┘                        │ WS: /ws/voice/{channelId}?ticket=…
        │                                │ (mesma sinalização de hoje)
        │  ◄─────────────────────────────┘
        │
        │        WebRTC (vídeo+áudio da party)
        ├──────────────────────────► participante 1
        ├──────────────────────────► participante 2
        └──────────────────────────► participante 3
             (voz entre eles continua P2P direto, sem passar pelo servidor)
```

O backend .NET continua **sem ver mídia**: ele só emite o ticket e manda o
serviço webparty se conectar. O invariante do projeto sobrevive — a mídia da
party nasce no serviço webparty, não no backend de contas.

### 4.2 Fase 2 — SFU

Substitui o `werift` por publicação **WHIP** num LiveKit (ou mediasoup)
auto-hospedado: Chromium → ffmpeg (1 encode VP8/H.264 + Opus) → LiveKit → N
assinantes. A voz entre participantes pode continuar na malha ou migrar para o
mesmo SFU (aí o consumo de upload dos participantes deixa de crescer com o grupo,
resolvendo de quebra a limitação de mesh que o `README.md` documenta).

### 4.3 Fase 3 — controle e interatividade

Datachannel `party_input` do **host** → serviço webparty → `page.mouse` /
`page.keyboard` do Playwright. Permite dar play, escolher episódio, fazer login
no alvo. Reaproveita a votação de pausa já existente: `playback_state` passa a ser
traduzido em comandos no navegador servidor em vez de `track.enabled = false`.

---

## 5. Mudanças por camada

### 5.1 Banco (`backend/Database.InitializeAsync`, acrescentar ao fim da lista)

```sql
CREATE TABLE IF NOT EXISTS party_sessions (
    id           uuid PRIMARY KEY,
    channel_id   uuid NOT NULL REFERENCES community_channels(id) ON DELETE CASCADE,
    url          varchar(2048) NOT NULL,
    status       varchar(20) NOT NULL CHECK (status IN ('starting','live','stopping','stopped','failed')),
    host_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    error        varchar(500) NULL,
    started_at   timestamptz NOT NULL DEFAULT now(),
    ended_at     timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_party_one_live_per_channel
    ON party_sessions(channel_id) WHERE status IN ('starting','live');
```

Novo arquivo `backend/Database.Party.cs`, no molde de `Database.Communities.cs`.

### 5.2 Backend .NET

`Models.cs`:

```csharp
public sealed record StartPartyRequest(string Url);
public sealed record PartySession(Guid Id, Guid ChannelId, string Url, string Status,
    Guid HostUserId, string? Error, DateTimeOffset StartedAt, DateTimeOffset? EndedAt);
```

`Program.cs` — três rotas, no padrão dos handlers existentes:

```
POST   /api/party/{channelId:guid}   { url }  → 201 { session } | 400 | 401 | 409 (já existe party viva)
GET    /api/party/{channelId:guid}            → 200 { session|null } | 401
DELETE /api/party/{channelId:guid}            → 204 | 401 | 403 (só host ou admin) | 404
```

Novo serviço `PartyOrchestrator` (singleton, com `HttpClient` tipado igual ao
`EmailSender`):

1. valida a URL contra a **allowlist** (§8);
2. `signaling.CreateTicket(channelId, partyBotUser)` — reaproveita o registry existente;
3. `POST {WEBPARTY_URL}/sessions` com `{ sessionId, channelId, url, ticket, signalingUrl }`,
   autenticado por `WEBPARTY_TOKEN` no header;
4. grava `party_sessions`; erro do serviço → status `failed` + mensagem pt-BR.

O `VoiceSignalingRegistry` precisa de um retoque mínimo: hoje `CreateTicket` recebe
um `AppUser`. Cria-se um `AppUser` sintético do robô (id fixo, `displayName` =
"WebParty") sem gravar no banco — o registry não persiste nada, então isso é seguro.

### 5.3 Serviço novo — `webparty/` (Node 22 + TypeScript)

```
webparty/
├── Dockerfile          # node:22-bookworm + chromium + xvfb + pulseaudio + ffmpeg
├── frontend/package.json        # playwright, werift, fastify, zod
└── src/
    ├── index.ts        # POST /sessions, DELETE /sessions/:id, GET /health
    ├── browser.ts      # Xvfb + contexto Chromium isolado por sala + captura
    ├── signaling.ts    # cliente WS do protocolo de /ws/voice (offer/answer/ice)
    ├── mesh.ts         # uma RTCPeerConnection por participante
    └── session.ts      # máquina de estados (§6) e limpeza de recursos
```

Ele fala **o protocolo de sinalização que já existe** — `signal_ready`,
`peer_joined`, `peer_left`, `offer`, `answer`, `ice_candidate` com
`targetSessionId`. Nenhuma mudança no `VoiceSignaling.cs` além do ticket.

### 5.4 Frontend

Mudança pequena, e é esse o ponto da opção C:

- `workspace-client.tsx`: novo `kind` de sala `"party"` (ou um botão "Iniciar
  WebParty" nas salas de voz), listado com o mesmo padrão de `.voice-tree-item`.
- `room-client.tsx`: o par robô chega como um `PeerInfo` normal. Só é preciso
  **rotulá-lo** (não desenhar medidor de microfone para ele, mostrar "AO VIVO —
  SERVIDOR" em vez de "P2P" no `.window-title`) e **não** enviar trilha de
  microfone para ele.
- Novo modal, no padrão de `.retro-modal` + `.classic-dialog`: campo de URL,
  aviso em pt-BR sobre DRM/ToS, botão `.account-primary` "Iniciar WebParty" e
  `.stop-button` "Encerrar WebParty".
- Estado da sessão por polling em `GET /api/party/{channelId}` a cada 2 s, no
  mesmo estilo dos outros pollings.
- `.stream-spec` passa a mostrar a origem: `servidor • 720p30 • áudio ligado`.

### 5.5 CSP (`frontend/worker/index.ts`) — não esquecer

Se o serviço webparty ganhar origem própria, ela entra em `connect-src`. Se a
Fase 3 usar um canvas/preview, revise `media-src`. **`frame-src 'none'` fica como
está** — a opção A foi descartada justamente por isso.

### 5.6 Infra

`docker-compose.yml` ganha o serviço `webparty` (`shm_size: 1gb` — Chromium
quebra sem isso). Não use `cap_add: SYS_ADMIN`; prefira `--no-sandbox` dentro de
um container já isolado, ou um perfil seccomp próprio.

Variáveis novas, em `frontend/.env.example`/`backend/.env.example` e no `README.md`:
`WEBPARTY_URL`, `WEBPARTY_TOKEN`, `WEBPARTY_ALLOWED_HOSTS`, `WEBPARTY_MAX_SESSIONS`.

---

## 6. Máquina de estados da sessão

```
        POST /api/party            serviço confirma
idle ──────────────────► starting ──────────────────► live
                            │                          │
                            │ erro / timeout 60 s      │ DELETE, último participante sai,
                            ▼                          │ crash do Chromium, ou TTL 4 h
                         failed ◄───────────────────── stopping ──► stopped
```

Regras:

- No máximo **uma sessão viva por sala** (garantido pelo índice único parcial).
- `starting` sem confirmação em 60 s → `failed` com mensagem pt-BR.
- Sala vazia por 2 min → `stopping` automático (economiza CPU).
- TTL duro de 4 h por sessão, para não deixar Chromium órfão consumindo recurso.

---

## 7. Modos de falha e mitigação

| Falha | Sintoma | Mitigação |
|---|---|---|
| Alvo com DRM | tela preta ou erro do player | Detectar `requestMediaKeySystemAccess` na página, marcar `failed` com mensagem clara. **Não contornar.** |
| Alvo detecta automação | captcha, bloqueio | Reportar `failed`. Não implementar evasão de detecção. |
| Alvo exige login | player não inicia | Fase 3 (controle do host). Perfil persistente, criptografado, isolado por sala (§8). |
| Chromium morre | party congela | Supervisor no serviço, `stopping` → `failed`, aviso na sala |
| Sem áudio | vídeo sem som | Sink PulseAudio dedicado por sessão; validar na Fase 0 |
| CPU estourada | frames caindo | 720p30 no MVP; limite `WEBPARTY_MAX_SESSIONS`; Fase 2 (SFU) para 1080p |
| NAT simétrico | party não conecta | Mesmo furo que já existe hoje: **falta TURN**. Uma party servidor-para-cliente sofre menos que a malha, mas ainda pode falhar. Avaliar coturn junto da Fase 2. |
| Ticket expira (45 s) | robô não entra | Emitir o ticket só quando o serviço estiver pronto para conectar, e permitir reemissão |

---

## 8. Segurança e privacidade

1. **SSRF é o risco número um.** A URL vem do usuário e é aberta por um navegador
   dentro da sua rede. Obrigatório: allowlist de hosts (`WEBPARTY_ALLOWED_HOSTS`),
   só `https:`, bloqueio de IP privado/loopback/link-local **após resolução DNS**,
   sem seguir redirect para fora da allowlist, e o container do webparty sem acesso
   à rede interna (rede Docker própria, sem enxergar `postgres` nem `backend`).
2. **Quem pode iniciar.** Restringir a admin, ou ao dono do servidor. Encerrar:
   host da sessão ou admin.
3. **Credenciais de terceiros.** Se a Fase 3 permitir login no alvo, o servidor
   passa a guardar sessão de um serviço externo — isso **contradiz frontalmente**
   a promessa atual do `README.md` ("a senha da Paramount+ continua somente no site
   oficial"). Se for adiante: perfil por sala, volume criptografado, zero log de
   eventos de input, e o `README.md` **precisa** ser reescrito para dizer a verdade.
4. **Autenticação serviço↔serviço.** `WEBPARTY_TOKEN` em header, comparação em
   tempo constante, serviço nunca exposto publicamente.
5. **Isolamento.** Um contexto Chromium por sala, destruído no fim. Sem perfil
   compartilhado entre salas.
6. **Legal.** Registrar no `README.md` que a WebParty serve para conteúdo aberto
   ou próprio, e que o usuário é responsável pelo que aponta.

---

## 9. Custo e capacidade (estimativa a validar na Fase 0)

| Item | Fase 1 (mesh) | Fase 2 (SFU) |
|---|---|---|
| CPU por sala | ~0,5 vCPU (Chromium) + ~0,4 vCPU por participante (encode) | ~1 vCPU total |
| RAM por sala | 1–1,5 GB | 1–1,5 GB |
| Upload por sala | 3 Mbps × N participantes | 3 Mbps × N (do SFU) |
| Teto prático | 4 participantes @720p30 | 15+ @1080p30 |

Railway cobra por uso — uma party 24/7 é cara. Daí o TTL de 4 h e o desligamento
por sala vazia.

---

## 10. Testes

- **Serviço webparty:** teste de unidade do validador de URL (o mais importante —
  cobrir `localhost`, `127.0.0.1`, `169.254.169.254`, `10.x`, redirect para IP
  privado, host fora da allowlist).
- **Backend:** rota rejeita URL fora da allowlist; 409 com party já viva; 403 para
  não-host no DELETE.
- **`tests/rendered-html.test.mjs`:** asserções de regex garantindo que o modal de
  WebParty, o aviso de DRM e a rota `/api/party` não sumam; e atualizar a asserção
  de CSP se a origem nova entrar.
- **Manual:** URL de teste sem DRM, 3 participantes, medir latência boca-a-ouvido
  contra a voz P2P.

---

## 11. Plano de execução

**Fase 0 — spike (bloqueado pela URL)**

1. Receber a URL e classificá-la na tabela do §2.2.
2. Container descartável: Xvfb + Chromium + PulseAudio + ffmpeg; abrir a URL,
   gravar 30 s com vídeo **e** áudio, medir CPU.
3. Decidir go/no-go. *Se der no-go por DRM, o plano para aqui e a recomendação é
   manter o compartilhamento de tela atual.*

**Fase 1 — MVP (≈ 1 semana de trabalho focado)**

4. `webparty/` esqueleto: Fastify, healthcheck, validador de URL + testes.
5. Captura Chromium → `MediaStream` no processo Node.
6. Cliente de sinalização falando o protocolo existente.
7. Malha: uma `RTCPeerConnection` por participante, com renegociação.
8. Backend: tabela, `Database.Party.cs`, `PartyOrchestrator`, as 3 rotas.
9. Frontend: modal, estado por polling, rótulo do par robô.
10. CSP, `docker-compose`, `frontend/.env.example`, `README.md`.
11. `npm run lint`, `npm test`, `dotnet build backend`, teste manual com 3 pessoas.

**Fase 2 — escala**

12. LiveKit (ou mediasoup) + publicação WHIP; ffmpeg com 1 encode.
13. Avaliar coturn (resolve também o furo de TURN que já existe hoje).
14. Migrar a voz para o SFU e aposentar a limitação de mesh do `README.md`.

**Fase 3 — controle**

15. Datachannel `party_input` (mouse/teclado do host) → Playwright.
16. `playback_state` passa a comandar o player do navegador servidor.
17. Perfil persistente **só se** as decisões do §8.3 forem aceitas.

---

## 12. Perguntas em aberto

1. **Qual é o alvo definitivo?** O informado (`play.juniorbelem.com`) está em
   espera por §2.1. Um servidor de mídia próprio destrava o plano inteiro.
2. Ele exige login? Se sim, você aceita que o servidor guarde essa sessão (§8.3)?
3. Quantas pessoas simultâneas, no pico? Isso decide se dá para ficar na Fase 1.
4. A WebParty é um novo `kind` de sala, ou um modo de uma sala de voz existente?
5. Quem pode iniciar: qualquer membro aprovado, dono do servidor, ou só admin?
6. Autohospedar o SFU (LiveKit no Railway) ou usar serviço gerenciado?
7. 720p30 no MVP é aceitável, ou 1080p é requisito desde o começo (o que empurra
   a Fase 2 para dentro do MVP)?

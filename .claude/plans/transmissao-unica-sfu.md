# Transmissão única (SFU) — plano ativo

**Status:** proposta pronta para executar. Aguarda 1 decisão (§9).
**Data:** 2026-08-23
**Substitui, na prática, o objetivo de** [`webparty.md`](webparty.md) — ver §10.

---

## 1. O problema real

O objetivo declarado é: **uma transmissão só, de uma origem para várias pessoas,
com todo mundo no mesmo ponto do vídeo, sem que quem transmite pague o custo N
vezes.**

Hoje a topologia é **malha (mesh)**: quem compartilha a tela abre uma
`RTCPeerConnection` por participante e **envia uma cópia do vídeo para cada um**.

| Participantes assistindo | Upload exigido de quem transmite (1080p30 ≈ 3 Mbps) |
|---|---|
| 1 | 3 Mbps |
| 2 | 6 Mbps |
| 3 | 9 Mbps |
| 4 | 12 Mbps |
| 5 | 15 Mbps |

Uma conexão residencial brasileira típica entrega 5–35 Mbps de **upload**. A
malha estoura entre 2 e 4 espectadores. E quando estoura, ela não falha limpo:
o navegador degrada cada par de um jeito diferente, cada um bufferiza diferente,
**e é aí que as pessoas saem de sincronia**. O `README.md` já documenta isso como
limitação conhecida ("o consumo de upload cresce a cada pessoa adicionada").

Ou seja: os dois sintomas que você citou — custo de transmissão e gente
dessincronizada — são **o mesmo problema**. Resolver o upload resolve a sincronia.

> Nota técnica: a malha de hoje já entrega os *mesmos quadros* para todo mundo —
> não existe o problema clássico de "cada um tocando sua própria cópia em ponto
> diferente". A dessincronia atual é consequência da saturação de upload. Com SFU
> a dispersão cai para a faixa de 100–400 ms, imperceptível numa conversa por voz.

---

## 2. A solução: SFU (Selective Forwarding Unit)

Quem transmite envia **uma vez** para um servidor, e o servidor replica para todos.

```
                    HOJE (mesh)                          COM SFU
                                            
        ┌─────────┐  3 Mbps ►  espectador 1     ┌─────────┐
        │  quem   │  3 Mbps ►  espectador 2     │  quem   │  3 Mbps ►  ┌─────┐ ► esp. 1
        │transmite│  3 Mbps ►  espectador 3     │transmite│  (uma vez) │ SFU │ ► esp. 2
        └─────────┘  3 Mbps ►  espectador 4     └─────────┘            └─────┘ ► esp. 3
         12 Mbps de upload ✗                     3 Mbps de upload ✓            ► esp. 4
```

O upload de quem transmite passa a ser **constante**: 3 Mbps com 2 ou com 20
pessoas. O custo sai do colo de uma pessoa e vira egresso do servidor — que é
elástico e mensurável (§7).

Ganhos que vêm de brinde:

- **Sincronia estável**, pelo motivo do §1.
- **Voz também para de escalar.** Hoje a voz é malha igual; com SFU cada
  participante manda 1 fluxo de áudio, não N.
- **Simulcast:** quem transmite manda 3 camadas (ex.: 1080p/720p/360p) e o SFU
  entrega a cada um a que a conexão dele aguenta. Quem tem internet ruim degrada
  sozinho, sem arrastar os outros.
- **Some o furo de TURN.** Hoje o projeto só tem STUN, e NAT simétrico/CGNAT
  quebra o P2P (limitação documentada no `README.md`). Com SFU todo mundo conecta
  num servidor de IP público — o problema deixa de existir.
- **Ninguém mais vê o IP de ninguém.** Hoje o P2P expõe IP entre participantes
  (o `README.md` avisa). Com SFU cada um só enxerga o servidor. É uma **melhora**
  de privacidade.
- **`room-client.tsx` encolhe muito** — ver §4.3.

Nada disso exige navegador no servidor, nem login em serviço de terceiro. **Quem
tem a conta continua abrindo o site no próprio navegador e compartilhando a tela,
exatamente como hoje.** Só o transporte muda.

---

## 3. Escolha do SFU: LiveKit

| Opção | Prós | Contras | Veredito |
|---|---|---|---|
| **LiveKit** | Go, um binário; SDK JS excelente; simulcast, TURN e E2EE embutidos; auth por JWT que o .NET emite sozinho; data channel pronto | Mais um serviço para operar | ✅ **Escolhido** |
| mediasoup | Controle fino, biblioteca Node | Você escreve toda a sinalização e a lógica de sala à mão | ❌ Reintroduz o código que queremos apagar |
| Janus / Jitsi | Maduros | Ops pesada, SDK menos ergonômico para este caso | ❌ |
| Cloudflare Calls | Serverless, casa com o Worker | Fecha em fornecedor, modelo de preço diferente | ⚠️ Alternativa se o egresso do Railway doer |

O ponto decisivo: o LiveKit **remove** código do projeto em vez de adicionar.
A autenticação é um JWT HS256 que o backend .NET assina com ~25 linhas, sem SDK —
o que respeita a regra de "nenhuma dependência supérflua" do projeto.

---

## 4. Mudanças por camada

### 4.1 Banco — `Database.InitializeAsync` (acrescentar ao fim da lista)

```sql
ALTER TABLE community_channels
    ADD COLUMN IF NOT EXISTS transport varchar(10) NOT NULL DEFAULT 'mesh'
    CHECK (transport IN ('mesh','sfu'));
```

Uma coluna, com default seguro. É ela que permite migrar **sala por sala**, sem
big bang (§6).

### 4.2 Backend .NET

**Novo `LiveKitToken.cs`** (molde de `PasswordHasher.cs` — estático, sem dependência):

```csharp
// JWT HS256 assinado com LIVEKIT_API_SECRET.
// claims: iss = apiKey, sub = identity, nbf, exp (+6h),
//         name = displayName,
//         video = { room, roomJoin: true, canPublish: true, canSubscribe: true }
public static string Create(string apiKey, string apiSecret, string room, AppUser user)
```

**Nova rota em `Program.cs`**, no lugar de `signal-ticket`:

```
POST /api/rtc/{channelId:guid}/token → 200 { token, url } | 401 | 404
```

Mesmo padrão dos handlers existentes: `CurrentUser` → `Results.Unauthorized()`,
checar `VoiceChannelExistsAsync`, devolver objeto nomeado.

**Deleções, depois da migração completa:**
- `VoiceSignaling.cs` inteiro (135 linhas)
- `POST /api/voice/{channelId}/signal-ticket`
- `GET /ws/voice/{channelId}`
- `app.UseWebSockets(...)`

A presença de voz (`voice_presence`, o heartbeat de 800 ms e o poll de 1 s) pode
até ficar, mas o LiveKit já publica presença e nível de áudio pelo próprio SDK —
vale trocar depois e apagar mais essa mecânica.

### 4.3 Frontend — a maior simplificação do projeto

Nova dependência: `livekit-client`. Ela **paga o próprio peso**: some de
[`frontend/app/room-client.tsx`](../../frontend/app/room-client.tsx) toda a mecânica de malha —

| Sai | Entra |
|---|---|
| `voiceMeshPeersRef`, `voiceMeshChannelsRef`, `voiceMeshAudiosRef`, `voiceMeshMicSendersRef`, `screenMeshSendersRef`, `pendingIceRef` | um `Room` do LiveKit |
| `handleSignalMessage`, `renegotiatePeer`, todo o offer/answer/ICE | `room.connect(url, token)` |
| `addTrack`/`removeTrack` por par + renegociação em N pares | `room.localParticipant.setScreenShareEnabled(true, { resolution, audio })` |
| `RTCDataChannel` por par + `broadcastWire` iterando pares | `room.localParticipant.publishData(payload, { reliable: true })` |
| `rtcConfig` com os STUN do Google | (o LiveKit entrega ICE/TURN) |

Estimativa: **~250–300 das 700 linhas saem.** O tipo `WireMessage` (`vote_request`,
`vote`, `vote_result`, `playback_state`, `screen_state`) fica **idêntico** — só
muda o meio por onde trafega. O `RoomClientHandle` (`prepareMicrophone`,
`changeMicrophone`, `setMuted`, `setOutputMuted`, `leaveVoice`) mantém a mesma
assinatura, então `workspace-client.tsx` **não muda**.

Simulcast na publicação da tela:

```ts
{ resolution: { width: 1920, height: 1080, frameRate: 30 },
  simulcast: true,                       // camadas 1080p / 720p / 360p
  audio: shareAudio }
```

UI: `.stream-spec` e o `.window-title` passam a distinguir a origem
(`AO VIVO — SFU` em vez de `AO VIVO — P2P`), e o `.connection-state` reflete o
estado do `Room`. Nenhuma classe CSS nova é necessária.

### 4.4 CSP — `frontend/worker/index.ts`

`connect-src` precisa da origem do LiveKit (`wss://…` e `https://…`). É o passo
que só quebra em produção; o teste de CSP em `tests/rendered-html.test.mjs` tem
que ser atualizado no mesmo commit.

### 4.5 Infra

`docker-compose.yml` ganha o serviço `livekit` (imagem `livekit/livekit-server`,
portas UDP 50000-60000 para mídia + 7880/7881). Variáveis novas em
`frontend/.env.example` / `backend/.env.example` / `README.md`:
`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `NEXT_PUBLIC_LIVEKIT_URL`.

⚠️ `NEXT_PUBLIC_LIVEKIT_URL` entra no bundle em **build time**, igual a
`NEXT_PUBLIC_API_URL` — mudou a URL, precisa rebuildar o frontend.

---

## 5. O que isso quebra (decisão de arquitetura explícita)

O projeto tem hoje um invariante: **"o backend nunca vê mídia"**. Um SFU quebra
esse invariante — a mídia passa a atravessar um servidor. Isso precisa de decisão
consciente, e o `README.md` precisa ser reescrito nos pontos afetados:

| Promessa atual | Depois do SFU |
|---|---|
| "Tela e chamada de voz trafegam diretamente entre os navegadores por WebRTC P2P em malha" | Passam por um SFU que **você** hospeda |
| "os participantes podem descobrir o IP um do outro" | **Deixa de ser verdade** — melhora |
| "Certas redes… ainda podem impedir o P2P" | **Deixa de ser verdade** — o SFU tem TURN |
| "o consumo de upload cresce a cada pessoa" | **Deixa de ser verdade** — é o ponto do plano |
| rodapé "Voz WebRTC P2P criptografada" | Continua criptografada em trânsito; decriptada no SFU **salvo se ligar E2EE** |

**E2EE é opcional e suportado** (insertable streams). Com ele ligado, o SFU
encaminha pacotes que não consegue ler — o melhor dos dois mundos. Custo: exige
navegador com suporte e um pouco de CPU no cliente. Recomendo **ligar**, já que o
público do app é um grupo pequeno em navegador moderno.

---

## 6. Migração em fases, sem big bang

A coluna `transport` do §4.1 permite conviver com as duas topologias:

**Fase 1 — infra e token (sem tocar no cliente) — ✅ FEITA em 2026-08-23**
1. ✅ `livekit` no `docker-compose` + `livekit.yaml` (UDP mux na 7882).
2. ✅ `backend/LiveKitToken.cs` + `POST /api/rtc/{channelId}/token`.
   JWT verificado fora do projeto: assinatura HS256 confere, `nbf`/`exp` corretos,
   grant `roomJoin/canPublish/canSubscribe/canPublishData`, base64url sem padding.
3. ✅ Coluna `transport` com default `'mesh'`. Nada mudou para o usuário.
4. ✅ Teste novo em `tests/rendered-html.test.mjs` (3/3 passando), `dotnet build` limpo,
   lint sem regressão (9 problemas antes e depois — todos pré-existentes).

⚠️ **Achado durante a Fase 1:** o arquivo de testes tem
`assert.doesNotMatch(packageJson, /livekit/i)` — alguém travou por teste que o
LiveKit **não** entre como dependência. É a decisão "P2P puro" codificada. A
Fase 2 precisa remover essa asserção **deliberadamente**, no mesmo commit em que
o `README.md` for reescrito (§5). Não remova de passagem para "fazer o teste passar".

**Fase 2 — cliente SFU atrás de flag**
4. `livekit-client` no `frontend/package.json`.
5. `room-client.tsx` ganha o caminho SFU **ao lado** do mesh, escolhido por
   `channel.transport`. Sim, o arquivo cresce temporariamente.
6. CSP + teste de CSP.
7. Criar uma sala de teste com `transport = 'sfu'` e validar com 3 pessoas.

**Fase 3 — virar a chave**
8. Medir: upload de quem transmite, dispersão entre espectadores, CPU, egresso.
9. Default da coluna passa a `'sfu'`; salas existentes migradas por `UPDATE`.

**Fase 4 — apagar o mesh (o commit mais satisfatório)**
10. Remover o caminho mesh de `room-client.tsx`, `VoiceSignaling.cs`, as rotas de
    ticket e WS, e `app.UseWebSockets`.
11. Reescrever as seções do `README.md` do §5.
12. Simulcast + E2EE ligados.

Rollback em qualquer ponto até a Fase 4: `UPDATE community_channels SET transport = 'mesh'`.

---

## 7. Custo — a conta honesta

O custo não some, ele **muda de dono**: sai do upload residencial de quem
transmite e vira egresso do servidor.

Filme de 2 h, vídeo a 3 Mbps:

| | Ingresso (servidor recebe) | Egresso (servidor envia) |
|---|---|---|
| por transmissão | 2,7 GB | — |
| por espectador | — | 2,7 GB |
| 4 espectadores | 2,7 GB | **10,8 GB** |

Alavancas para reduzir, em ordem de eficácia:

1. **Cap em 720p30 (~1,8 Mbps)** — corta ~40% do egresso. Para assistir junto num
   grupo pequeno, a diferença perceptual é pequena.
2. **Simulcast** — quem está no celular puxa a camada de 360p, não a de 1080p.
3. **Hospedar o LiveKit onde o egresso é barato** (VPS com tráfego generoso) em
   vez de plataforma com egresso metrado.
4. Desligar o vídeo quando ninguém está assistindo.

Confira o preço de egresso vigente do seu provedor antes de fechar — é a variável
que decide entre auto-hospedar num VPS e usar Railway/LiveKit Cloud.

---

## 8. Testes

- **Backend:** o JWT gerado valida contra a chave; rota nega sem sessão; nega em
  sala inexistente; expiração correta.
- **`tests/rendered-html.test.mjs`:** regex travando a rota `/api/rtc/`, a
  publicação da tela via SDK e a nova origem na CSP.
- **Manual, com números (é o que prova o plano):** 4 pessoas, medir o upload de
  quem transmite antes e depois (tem que sair de ~12 Mbps para ~3 Mbps), e a
  dispersão de tempo entre espectadores (alvo: < 500 ms).
- **Rede ruim:** um participante com upload limitado — validar que o simulcast
  degrada só ele.

---

## 9. Hospedagem — decidida: Railway ⚠️ com uma verificação antes

**Decisão:** LiveKit no Railway, junto do backend e do frontend.

Tudo o mais está decidido no documento: LiveKit, migração por coluna `transport`,
E2EE ligado, cap de qualidade a definir na medição da Fase 3.

### 9.1 O risco a verificar primeiro: UDP

WebRTC quer **UDP** para mídia. O LiveKit normalmente pede uma faixa UDP aberta
(ex.: 50000–60000) ou uma porta UDP única em modo mux.

O Railway expõe serviços por **HTTP e TCP proxy**. Se não houver ingresso UDP
disponível no seu plano, o LiveKit tem que rodar em **modo TCP** (`rtc.tcp_port`,
ICE/TURN sobre TCP). Isso **funciona**, e é inclusive o fallback que o LiveKit usa
em redes corporativas — mas tem custo real para vídeo:

| | UDP | TCP (fallback) |
|---|---|---|
| Perda de pacote | descarta o quadro e segue | retransmite e **trava a fila** (head-of-line blocking) |
| Latência sob perda | estável | picos e acúmulo |
| Efeito prático num filme | leve artefato | travadinhas e atraso crescente |

**Primeiro passo da Fase 1, antes de qualquer código:** confirmar no painel do
Railway se dá para expor UDP neste projeto.

- **Se der UDP:** segue o plano como está.
- **Se não der:** três saídas, em ordem de preferência —
  1. **LiveKit num VPS barato** só para a mídia (Hetzner/Contabo), mantendo
     backend, frontend e Postgres no Railway. É o arranjo mais comum e resolve
     UDP e egresso de uma vez. Muda pouco no plano: só o endereço em
     `LIVEKIT_URL` / `NEXT_PUBLIC_LIVEKIT_URL`.
  2. **LiveKit Cloud** — free tier, UDP e TURN globais resolvidos, zero ops.
  3. **Aceitar o modo TCP no Railway** e compensar com cap de qualidade mais
     agressivo (720p ou 480p) e simulcast. Mesmo assim, é melhor do que a malha
     de hoje estourando o upload de quem transmite.

### 9.2 Egresso metrado

No Railway o egresso é cobrado por GB. Com os números do §7 (10,8 GB por filme
de 2 h com 4 espectadores), vale ligar o cap de 720p desde o começo e medir na
Fase 3 antes de liberar 1080p.

---

## 10. Relação com o `webparty.md`

O [`webparty.md`](webparty.md) resolvia um problema diferente — "ninguém precisa
hospedar a aba" — e está **parado** por causa do alvo (§2.1 de lá).

Este plano entrega os objetivos que você descreveu — **transmissão única,
um-para-muitos, todo mundo no mesmo momento, sem custo N×** — sem depender
daquilo. Quem tem a conta do serviço continua abrindo o site no próprio
navegador. Se um dia existir um alvo próprio (Jellyfin/Emby/Plex), o navegador no
servidor entra como *mais um publicador* neste mesmo SFU — os dois planos se
somam, e este aqui é pré-requisito do outro.

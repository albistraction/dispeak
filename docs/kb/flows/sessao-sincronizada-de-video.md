---
type: flow
id: sessao-sincronizada-de-video
title: Sessão sincronizada de vídeo (assistir junto)
module: assistir-junto
entrypoints: ["botão de sessão sincronizada (link de vídeo)", "busca e escolha de vídeo do YouTube", "título do catálogo FilmesJr", "GET /api/youtube/search", "mensagens sync_start / sync_state / sync_stop no canal P2P", "mensagem sync_state na sinalização"]
tables: [filmesjr_progress]
confidence: media
---
# Sessão sincronizada de vídeo (assistir junto)

## Em uma frase

Uma pessoa da chamada escolhe um vídeo (link direto, YouTube ou um título do catálogo) e vira o **condutor**. Cada participante toca **a sua própria cópia** do vídeo, e só a posição e o play/pausa circulam entre os navegadores, para que todos vejam o mesmo momento. O vídeo em si nunca passa pela chamada nem pelo backend.

**Entrada:** o endereço do vídeo · **Saída:** todos da sala vendo o mesmo trecho, com o condutor no controle
**Dispara por:** iniciar uma sessão pelo link, pela busca do YouTube ou pelo catálogo

## Visão geral

```mermaid
sequenceDiagram
  actor C as Condutor
  participant NC as Navegador do condutor
  participant Sinal as Sinalização
  participant NS as Navegadores dos seguidores
  C->>NC: escolhe o vídeo
  NC->>NS: sync_start (endereço, título, posição, pausado) pelo canal P2P
  NC->>Sinal: sync_state (estado da sessão)
  Sinal->>Sinal: guarda o último estado da sala
  NS->>NS: cada um carrega a própria cópia do vídeo
  loop a cada 2 s e a cada play/pausa/pulo
    NC->>NS: sync_state (posição, pausado)
    NS->>NS: corrige a diferença
  end
  C->>NC: encerra
  NC->>NS: sync_stop
```

## Linha do tempo

### 1. Escolher o vídeo

Na chamada, a pessoa cola um link de vídeo (arquivo de vídeo direto), busca no YouTube ou escolhe um título do catálogo privado FilmesJr. A busca do YouTube passa pelo backend, que guarda a chave da API do YouTube. Quem inicia vira o **condutor**.

- **Entra:** link, termo de busca (2 a 100 caracteres) ou título · **Sai:** vídeo carregado no player do condutor
- **Dá errado quando:** busca sem chave configurada → 503 "Busca de vídeos do YouTube ainda não configurada no backend."; o YouTube não responde → 502; mais de 60 buscas por minuto → 429
- <details><summary>Código</summary>

  `startSyncSessionWithOptions` em `frontend/app/room-client.tsx:5309` · YouTube `:5560-5572` · busca `backend/Endpoints/MediaEndpoints.cs:39-47` · leitura do endereço `frontend/app/playback-sync.ts:123`
  </details>

### 2. Avisar os outros e guardar o estado

O condutor envia `sync_start` pelo canal de dados P2P de cada participante, com endereço, título, posição, se está pausado e o tipo (vídeo direto ou YouTube). Também envia o estado à sinalização, que guarda **o último estado aceito da sala**. Assim, quem entrar depois recebe a sessão já no `signal_ready`, mesmo que o condutor esteja longe. O backend só aceita estados mais novos que o atual (ordem por época e revisão), e isso vale entre réplicas pelo Redis, para que um aviso atrasado não volte o vídeo para trás. Esse estado fica só na memória ou no Redis, vale por até 12 h e é apagado quando a sala esvazia.

- **Entra:** endereço, título, posição, pausado · **Sai:** `sync_start` aos participantes; estado da sala guardado
- **Dá errado quando:** dados maiores que o permitido (id acima de 100 caracteres, endereço acima de 2000) → o backend ignora em silêncio
- <details><summary>Código</summary>

  mensagens `frontend/app/room-client/types.ts:37-40` · gravação do estado `backend/Realtime/VoiceSignaling.cs:1416-1441` · limpeza da sala `:560` · validade `MaxSyncSnapshotAge` (12 h) em `:90`
  </details>

### 3. Cada um carrega a própria cópia

Cada seguidor abre o vídeo no próprio navegador: o arquivo direto num player comum ou o YouTube pelo player oficial dele. Para o seguidor, a barra do YouTube fica escondida, porque só o condutor controla. Nada do vídeo passa pela chamada de voz.

- <details><summary>Código</summary>

  carga do YouTube `frontend/app/room-client.tsx:5485`
  </details>

### 4. Manter todos no mesmo ponto

O condutor envia a posição a cada 2 s e na hora em que dá play, pausa ou pula. Cada seguidor compara com a sua posição:

| Diferença | O que o seguidor faz |
|---|---|
| até 0,3 s | nada, para não ficar oscilando |
| de 0,3 s a 2 s | acelera ou desacelera o vídeo, no máximo 10% |
| mais de 2 s | pula direto para a posição do condutor |

Volume, tela cheia e Picture-in-Picture são de cada um. Play, pausa e pulo são do condutor. Os espectadores podem pedir uma pausa pela [votação de pausa](../_inventario.md) (maioria simples), sem depender do condutor.

- <details><summary>Código</summary>

  regra de correção `frontend/app/playback-sync.ts` (testada em `tests/playback-sync.test.mjs`) · votação `frontend/app/room-client.tsx:7161`
  </details>

### 5. Progresso do catálogo

Para títulos do catálogo FilmesJr, a posição é guardada no banco por sala e título. Na próxima vez, a sala pode **continuar de onde parou**.

- **Grava:** [filmesjr_progress](../database/principal/assistir-junto/filmesjr_progress.md)
- <details><summary>Código</summary>

  `GET/PUT /api/filmesjr/rooms/{roomId}/progress/{titleId}` em `backend/Endpoints/MediaEndpoints.cs:94-103` · `saveCatalogProgress` em `frontend/app/room-client.tsx`
  </details>

### 6. Encerrar

O condutor encerra (`sync_stop`) e o estado guardado é apagado. Se o condutor sai da chamada, a sinalização avisa os outros que a sessão acabou.

- <details><summary>Código</summary>

  fim ao sair `PublishSyncStopAsync` em `backend/Realtime/VoiceSignaling.cs:1122,1142-1146`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Alguém entra no meio | Recebe a sessão no `signal_ready` e o condutor reenvia `sync_start` quando o canal P2P abre |
| O condutor sai da chamada | A sessão termina para todos |
| Vídeo do YouTube bloqueado para incorporação ou indisponível na região de alguém | *Suposição:* aquela pessoa fica sem imagem, porque cada um carrega a própria cópia (não confirmei o tratamento de erro do player) |
| Link de vídeo que exige login ou tem DRM | Não funciona: o Dispeak não contorna DRM (regra do projeto) |

## Efeitos colaterais

Estado da sessão em memória ou no Redis; progresso do catálogo em `filmesjr_progress`; a presença de voz marca quem tem sessão e quem conduz. O backend não baixa, não repassa e não guarda o vídeo.

## Perguntas em aberto

- Dá para passar o papel de condutor para outra pessoa sem encerrar a sessão? Não achei transferência explícita em `types.ts` nem em `VoiceSignaling.cs`.
- A votação de pausa (fluxo 30 do inventário) ainda não tem documento próprio.

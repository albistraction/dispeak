---
type: flow
id: compartilhar-e-assistir-transmissao
title: Compartilhar a tela ou a webcam e assistir
module: transmissao
entrypoints: ["botão Compartilhar tela", "botão de webcam", "botão Assistir / selo Ao vivo", "POST /api/calls/{roomId}/sfu/sessions", "POST /api/calls/{roomId}/sfu/sessions/{sessionId}/tracks", "PUT /api/calls/{roomId}/sfu/sessions/{sessionId}/renegotiate", "PUT /api/calls/{roomId}/sfu/sessions/{sessionId}/tracks/update", "PUT /api/calls/{roomId}/sfu/sessions/{sessionId}/tracks/close", "DELETE /api/calls/{roomId}/sfu/sessions/{sessionId}"]
tables: []
confidence: media
---
# Compartilhar a tela ou a webcam e assistir

## Em uma frase

Quem está na chamada transmite a tela (com o som dela) ou a webcam **uma vez só** para o servidor de mídia da Cloudflare (SFU), **cifrada ponta a ponta no navegador**; cada pessoa que clica em "Assistir" recebe dali. O backend do Dispeak só autoriza e repassa identificadores, e nunca vê a imagem nem o som.

**Entrada:** a tela, janela, aba ou webcam escolhida · **Saída:** a transmissão anunciada na sala e aberta no player de quem assiste
**Dispara por:** botão de compartilhar tela ou webcam (transmitir); botão "Assistir" ou selo "Ao vivo" (assistir)

## Visão geral

```mermaid
sequenceDiagram
  actor T as Quem transmite
  participant NT as Navegador (transmissor)
  participant API
  participant SFU as Cloudflare SFU
  participant NE as Navegador (espectador)
  T->>NT: escolhe a tela e a qualidade
  NT->>API: cria sessão no SFU e publica as faixas
  API->>SFU: repassa (com a credencial do Dispeak)
  NT->>SFU: vídeo + áudio cifrados (duas camadas de qualidade)
  NT->>NE: chave de cifra pelo canal P2P
  NT->>NE: anúncio "transmitindo" (sinalização + canal P2P)
  NE->>API: cria sessão e assina as faixas daquela pessoa
  API->>API: confere: mesma sala, faixa publicada de verdade
  SFU->>NE: quadros cifrados
  NE->>NE: decifra e mostra no player
```

## Linha do tempo

### 1. Escolher o que transmitir

Só quem já está na chamada de voz, com a sessão confirmada, pode transmitir. O navegador abre o seletor do sistema (tela inteira, janela ou aba) e pede também o som. Numa aba, vai só o som da aba. Em janela ou tela inteira, as vozes da chamada também vão junto, e o aviso recomenda usar fone. A qualidade escolhida no modal (até 1080p, 30 FPS por padrão ou 60 FPS por opção; perfil "jogo" ou "nitidez") **não é reduzida** depois para aliviar a máquina: problema de desempenho se corrige na causa. O áudio da tela nunca passa pelos filtros de voz. No app desktop do Windows a captura é nativa ([ADR 0005](https://github.com/albistraction/dispeak/blob/main/docs/adr/0005-codificacao-nativa-da-tela-no-desktop.md)). A webcam pede a câmera em 1280×720 a 30 FPS, sem nenhum tratamento de imagem.

- **Entra:** fonte escolhida, perfil e taxa de quadros · **Sai:** faixas de vídeo e áudio prontas
- **Dá errado quando:** a pessoa cancela o seletor → nada acontece; sem permissão → aviso
- <details><summary>Código</summary>

  `shareScreen` em `frontend/app/room-client.tsx:6245` · webcam `:6557` · restrições `frontend/app/screen-capture.ts` · qualidade `frontend/app/screen-quality.ts`
  </details>

### 2. Publicar no SFU, cifrado

O navegador pede ao backend uma sessão no SFU da Cloudflare. O backend guarda a credencial da Cloudflare (ninguém mais a vê), cria a sessão e anota a quem ela pertence e em que sala está. Depois o navegador publica as faixas, enviando ao backend só a descrição técnica da conexão (SDP) e identificadores, que o backend repassa à Cloudflare. Antes de sair do navegador, **cada quadro é cifrado** (AES-GCM) com uma chave que só os participantes têm; a chave é entregue a cada um pelo canal de dados P2P, nunca pelo backend ([ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md)). O vídeo vai em **duas camadas** (simulcast): a cheia, na qualidade escolhida, e uma reserva leve para quem tem rede ruim ([ADR 0003](https://github.com/albistraction/dispeak/blob/main/docs/adr/0003-simulcast-e-webcam-pelo-sfu.md)). Assim o upload de quem transmite não cresce com o número de espectadores.

- **Entra:** SDP e lista de faixas · **Sai:** sessão e faixas registradas (em memória ou no Redis, validade de 6 h)
- **Dá errado quando:** o SFU não está configurado, o navegador não sabe cifrar quadros ou a negociação falha → a transmissão vai **direto pela malha P2P** (já cifrada ponta a ponta pelo próprio WebRTC), sem desligar; mais de 180 pedidos ao SFU por minuto → 429
- <details><summary>Código</summary>

  rotas `backend/Endpoints/VoiceEndpoints.cs:84-170` · credencial `backend/Integrations/CloudflareSfuService.cs` · dono e sala `backend/Realtime/SfuSessionRegistry.cs` · `publishScreenTransport` em `frontend/app/room-client.tsx:6158` · cifra `frontend/app/room-client/e2ee.ts`
  </details>

### 3. Anunciar na sala

O navegador avisa a sala de que está transmitindo: pela sinalização (`sfu_media_state`, com os identificadores das faixas no SFU) e pelo canal P2P (`media_state`). O backend marca a pessoa como "transmitindo", e o selo **Ao vivo** aparece ao lado do nome dela na lista de membros de todo o servidor ([canal do workspace](canal-de-tempo-real-do-workspace.md)). Quem entra depois recebe o anúncio no `signal_ready`.

- **Sai:** `sfu_media_state` aos participantes; selo "Ao vivo" pela presença de voz
- <details><summary>Código</summary>

  mensagem montada em `frontend/app/room-client.tsx:3725` (tela) e `:6651` (webcam), recebida em `:2503` · estado no backend `backend/Realtime/VoiceSignaling.cs:209-224`
  </details>

### 4. Assistir

Quem clica em "Assistir" vê o player abrir **na hora** em "Conectando…". Se a pessoa ainda não está na chamada, entra primeiro. Depois o navegador cria a própria sessão no SFU e **assina** as faixas de quem transmite. O backend só aceita assinar uma faixa que foi publicada **na mesma sala** em que a pessoa tem acesso, para que ninguém assista à transmissão de outra sala. Os quadros chegam cifrados e são decifrados no navegador; quadro sem chave ou que não confere é **descartado, nunca exibido**. Se a chave ainda não chegou, o navegador a pede pelo canal P2P. O espectador começa na camada cheia e só desce para a reserva se a rede piorar de verdade (perda de pacotes), voltando quando ela se recupera. Se demorar 12 s, o pedido é repetido uma vez. Na segunda falha aparece um erro com "Tentar de novo", e a falha pode virar um [relatório automático](relatorio-automatico-de-qualidade.md).

- **Entra:** quem transmite e o tipo (tela, webcam) · **Sai:** player com a transmissão
- **Dá errado quando:** a faixa não está publicada nesta sala → 400 "Track remota indisponível nesta sala."; a assinatura no SFU falha → pede a quem transmite que mande **só para ele** pela malha P2P (`request_mesh_fallback`)
- <details><summary>Código</summary>

  máquina do "Assistir" `frontend/app/room-client/live-watch.ts` (12 s, 2 tentativas) · `subscribeSfuBroadcast` em `frontend/app/room-client.tsx:4275` · validação `ValidateTrackRequestAsync` em `backend/Realtime/SfuSessionRegistry.cs` · troca de camada `frontend/app/room-client/sfu-layer.ts`
  </details>

### 5. Ver do jeito que quiser

Cada transmissão tem um controlador próprio: volume (guardado por pessoa no aparelho), mudo, tela cheia só do player, abrir **em outra janela** e Picture-in-Picture. Dá para assistir várias ao mesmo tempo, em grade. Ao sair da sala de voz para ler um canal de texto, a transmissão segue num **miniplayer** arrastável no canto. Nada disso abre um caminho novo de rede: é a mesma mídia mostrada em outro lugar.

- <details><summary>Código</summary>

  `frontend/app/room-client/media-controller.tsx` · `stream-popout.ts` · `miniplayer.tsx` · volumes `stream-volume.ts` (chave local `dispeak-stream-volumes`)
  </details>

### 6. Parar

Parar a transmissão (ou sair da chamada) fecha as faixas no SFU, apaga o registro da sessão no backend e retira o anúncio, e o selo "Ao vivo" some. Quando alguém sai da sala, a chave de cifra é **trocada**, para que quem saiu não consiga decifrar o que vier depois.

- **Sai:** `tracks/close` e `DELETE` da sessão; anúncio `active: false`; chave nova
- <details><summary>Código</summary>

  `backend/Endpoints/VoiceEndpoints.cs:132-170` · rotação de chave `rotateE2eeKey` em `frontend/app/room-client/e2ee.ts`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Sem SFU configurado ou navegador sem cifra de quadros | Tudo vai pela malha P2P; o upload de quem transmite cresce com o número de espectadores |
| A conexão com o SFU cai | Quem transmite republica sozinho ou encerra com aviso (recuperação da transmissão, ainda não documentada nesta base) |
| A chamada reconecta com sessão nova | A tela é republicada para a sessão nova ([reconexão](reconexao-da-chamada.md)) |
| O navegador bloqueia o som automático | O vídeo segue mudo e aparece "Ativar áudio" |
| O navegador bloqueia a outra janela | "Não foi possível abrir a transmissão em outra janela." |

## Efeitos colaterais

Registro em memória ou no Redis de cada sessão do SFU (dono, sala, faixas publicadas), por até 6 h ou até ser fechada. Nenhuma tabela do banco é tocada. **Nunca** passa imagem, som ou chave de cifra pelo backend. *Suposição:* o uso do SFU consome a cota da conta Cloudflare configurada em `CLOUDFLARE_SFU_APP_ID`. Não confirmei o plano.

## Perguntas em aberto

- A recuperação da transmissão que caiu (republicar, resgate de quadro-chave, fallback por espectador) e a prioridade da voz sobre a tela foram deixadas para documentos próprios (fluxos 25 e 26 do [inventário](../_inventario.md)). O detalhe técnico está em [media-and-webrtc.md](https://github.com/albistraction/dispeak/blob/main/docs/agent-index/media-and-webrtc.md) e no guia [transmissao.md](https://github.com/albistraction/dispeak/blob/main/docs/transmissao.md).
- A sequência do navegador foi montada a partir dos pontos de entrada e do índice técnico, sem ler `room-client.tsx` de ponta a ponta; por isso a confiança é média.
- Não há limite de espectadores nem de transmissões simultâneas por sala no backend (procurei em `SfuSessionRegistry.cs` e `VoiceEndpoints.cs`). Há um limite de custo esperado no SFU?

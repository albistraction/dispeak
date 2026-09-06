# Concord Desktop

Cliente Windows nativo em `desktop/` (C#/.NET 8, WPF, WebView2,
Velopack) — casca em volta da mesma interface publicada no Railway, nunca uma
cópia dela. Ver também [`desktop/README.md`](../../desktop/README.md) para
como rodar/empacotar/publicar.

## Por que existe

Nenhum navegador oferece "capture só o áudio deste processo" de forma
confiável. O Concord web já tenta isolar áudio por janela via
`getDisplayMedia({ windowAudio: "window" })` (ver `media-and-webrtc.md`), mas
isso depende do navegador suportar a faixa de áudio por janela — quando não
suporta, o fallback é "Tela inteira", que inclui Discord e todo o resto. O
desktop resolve isso de verdade via WASAPI process loopback.

## Peças e onde ficam

| Peça | Arquivo |
|---|---|
| Só a origem `CONCORD_WEB_URL` fala com o nativo | `desktop/Concord.Desktop/Security/TrustedOriginPolicy.cs` |
| Inicialização do WebView2 (DevTools, permissões, navegação externa) | `desktop/Concord.Desktop/WebViewHost/WebViewHostService.cs` |
| Protocolo de mensagens JSON tipadas + validação + rate limit | `desktop/Concord.Desktop/Bridge/NativeMessage*.cs` |
| Roteamento das mensagens (único ponto de entrada/saída) | `desktop/Concord.Desktop/Bridge/WebViewMessageBridge.cs` |
| Transporte de áudio/vídeo nativo→JS (shared buffer, sem base64) | `desktop/Concord.Desktop/Bridge/Native{Audio,Video}Bridge.cs` |
| Lista de janelas capturáveis (só sessão do usuário atual) | `desktop/Concord.Desktop/Capture/ProcessEnumerator.cs` |
| Captura de áudio WASAPI por processo | `desktop/Concord.Desktop/Capture/WasapiProcessLoopbackEngine.cs` |
| Captura de vídeo por DXGI Desktop Duplication, recorte e escala D3D11 (nome `Wgc...` é legado) | `desktop/Concord.Desktop/Capture/WgcWindowVideoCaptureEngine.cs` |
| Orquestra start/stop/lifecycle de uma captura | `desktop/Concord.Desktop/Capture/NativeCaptureCoordinator.cs` |
| Versão do frontend + manifesto/apply do executável (Velopack) | `desktop/Concord.Desktop/Updates/*.cs` |
| Consumo do bridge no frontend (`window.concordDesktop`) | `app/concord-desktop.ts` |
| Consumo do ring buffer de áudio → `MediaStreamTrack` | `app/desktop-capture-audio.ts` |
| Consumo do buffer de vídeo → `MediaStreamTrack` | `app/desktop-capture-video.ts` |
| Ligação no modal de transmissão ("Capturar jogo") | `app/room-client.tsx` (`startDesktopGameCapture`, `publishCapturedScreenStream`) |
| Manifesto de versão do frontend/app nativo | `backend/Program.cs` (`GET /api/app-version`, `GET /api/desktop/manifest`) |

## Protocolo de mensagens

Só estes nove tipos existem, sempre `{"type": "...", "payload": {...}}` via
`postMessage`/`PostWebMessageAsJson` (nunca `ExecuteScriptAsync` com string
interpolada):

| Tipo | Direção | Payload |
|---|---|---|
| `native.ready` | web → nativo | `{}` — handshake inicial |
| `native.capabilities` | nativo → web | versão do app, suporte a captura por processo/janela, DevTools ligado |
| `capture.listProcesses` | web → nativo (pedido) e nativo → web (resposta, mesmo tipo) | resposta: `{ sources: CaptureSourceDto[] }` |
| `capture.start` | web → nativo | `{ processId, windowHandle? }` |
| `capture.stop` | web → nativo | `{}` |
| `capture.state` | nativo → web | `{ state, processId, audioLevel, reason }` |
| `capture.error` | nativo → web | `{ code, message }` |
| `update.available` | nativo → web | `{ version, mandatory }` |
| `update.ready` | nativo → web | `{ version }` |

Toda mensagem passa, nessa ordem, por `TrustedOriginPolicy` (origem exata do
frame remetente) → `NativeMessageValidator` (tamanho ≤ 8 KiB, JSON válido,
tipo conhecido, direção correta, campos obrigatórios) →
`NativeMessageRateLimiter` (janela deslizante por tipo). `capture.start`
nunca confia no `processId`/`windowHandle` recebido: `WebViewMessageBridge`
recalcula a lista de janelas visíveis da sessão atual e só aceita se o
pedido bater com uma entrada real dela.

## Áudio e vídeo: por que shared buffer, não JSON

PCM e frames de vídeo nunca viram JSON nem base64. Um
`CoreWebView2SharedBuffer` é criado do lado nativo e repassado ao script via
`PostSharedBufferToScript`; o JS recebe um `ArrayBuffer` de verdade mapeado
na mesma memória (evento `sharedbufferreceived` em `chrome.webview`). Áudio
usa um ring buffer real (produtor único/consumidor único, protocolo
"escreve dado, depois publica contador" — nunca lê quadro parcial mesmo sem
lock); vídeo usa "quadro mais recente vence" porque atraso é aceitável ali e
não em áudio. Do lado JS, o áudio alimenta um `AudioWorklet` →
`MediaStreamAudioDestinationNode` → `MediaStreamTrack`; o vídeo alimenta um
`MediaStreamTrackGenerator` (Breakout Box) com `VideoFrame`s construídos a
partir dos bytes BGRA. As duas faixas resultantes entram na malha WebRTC
exatamente como uma faixa de `getDisplayMedia` entraria — `RoomClient` não
sabe nem precisa saber a origem da faixa.

O caminho de vídeo limita os quadros pelo relógio QPC entregue pelo DXGI,
recorta a janela e reduz para o tamanho solicitado no video processor D3D11
**antes** da leitura GPU→CPU. A textura de staging e o `byte[]` de destino são
reutilizados. Ainda existe uma cópia final de BGRA da GPU para a memória
compartilhada do WebView2; o consumidor JS mantém no máximo um `VideoFrame`
pendente e libera cada `CoreWebView2SharedBuffer` ao trocar ou parar a faixa.

O WASAPI opera em modo orientado a evento, já solicita float32 estéreo/48 kHz
(formato do AudioWorklet/WebRTC) e reutiliza arrays do pool. O medidor visual
é publicado no máximo 10 vezes por segundo; amostras de áudio continuam sem
essa limitação. Mensagens nativas para o WebView2 são enfileiradas no
dispatcher, nunca bloqueiam a thread de captura esperando a UI.

## Isolamento do áudio do jogo — como é garantido estruturalmente

`WasapiProcessLoopbackEngine` só sabe ativar
`AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK` com
`PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE` contra um `processId`
específico — **não existe, no código, nenhuma forma de pedir loopback global
do dispositivo**. `NativeCaptureCoordinator` também nunca aceita um
`processId` que não veio da última enumeração de janelas da sessão atual
(`ProcessEnumerator`), então o JS não pode "adivinhar" um PID de outro
usuário ou sessão. Ver `NativeCaptureCoordinatorTests.StartAsync_NeverTargetsAnotherProcessLikeDiscord`
e `LoopbackActivationParams_OnlyEverBuildsProcessTreeMode_NeverGlobal`.

## Atualização — quem decide "agora é seguro"

- **Frontend (web)**: o desktop nunca recarrega o WebView2 sozinho. Ele só
  detecta versão nova (`/api/app-version`) e emite `update.available`; o
  React, que já sabe se o usuário está numa chamada, decide a hora de
  `location.reload()`.
- **App nativo**: `DesktopUpdateService` baixa e valida SHA-256 em segundo
  plano e emite `update.ready`, mas só aplica automaticamente
  (`ApplyOnNextRestartAsync`) quando o manifesto é `mandatory` **e**
  `NativeCaptureCoordinator.IsCapturing` é falso. Fora isso, a troca some
  para o próximo fechamento orgânico do app ou para o clique do usuário em
  "reiniciar".

## Ameaça modelada: página comprometida dentro do WebView2

Ver o cabeçalho de `Security/TrustedOriginPolicy.cs`. Resumo: mesmo que a
origem confiável sofra um XSS, o pior que ela consegue é (a) listar janelas
da própria sessão do usuário — nada sensível além do que o Alt+Tab já
mostra — e (b) iniciar uma captura de áudio/vídeo de um processo que o
próprio usuário já pode ver na tela. Não há acesso a arquivo, terminal,
outro processo arbitrário, nem a uma origem diferente da confiável.

## Limitações conhecidas

- Exige Windows 10 build 20348+ para captura de áudio por processo.
- Jogos com tela cheia exclusiva, anti-cheat ou DRM podem recusar a captura
  de janela; o app detecta (heurística de quadro em branco persistente) e
  avisa via `capture.error`, não tenta contornar.
- Vídeo é capturado pelo DXGI na resolução do monitor, mas janela/área é
  recortada e reduzida na GPU para o limite pedido (normalmente 1080p) antes
  da leitura para CPU. O WebRTC ainda aplica seu orçamento de bitrate e pode
  reduzir resolução em rede congestionada.
- Ainda há uma fronteira cara BGRA GPU→CPU→shared buffer→`VideoFrame`. Para
  eliminar essa última cópia e garantir encoder de hardware seria necessário
  um sender WebRTC nativo alimentado diretamente por textura D3D11. Além
  disso, a topologia atual é mesh P2P: cada espectador adiciona encode/upload;
  escala semelhante a Discord/Teams para grupos exige SFU.
- Casca de UI é WPF, não WinUI3 — trocada depois de bugs reais do
  WindowsAppSDK (build fora do Visual Studio completo, dependência frágil do
  Windows App Runtime instalado na máquina do usuário). WPF builda com
  `dotnet build`/`dotnet publish` puro e é totalmente self-contained, sem
  runtime externo — ver "Por que WPF, não WinUI3" em `desktop/README.md`.
- O app inteiro compila limpo e os 92 testes passam com `dotnet
  build`/`dotnet test` puro; a instalação real via `vpk`/Velopack foi testada
  e abre a janela sem nenhuma dependência de runtime pré-instalada. O que
  ainda não foi validado com hardware real: WASAPI process loopback contra um
  jogo de verdade tocando áudio, e DXGI Desktop Duplication contra uma janela
  de jogo real — ver "O que ainda precisa de verificação manual" em
  `desktop/README.md`.

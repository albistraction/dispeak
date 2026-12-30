# Dispeak Desktop

Cliente Windows nativo em `desktop/` (C#/.NET 8, WPF, WebView2,
Velopack) — casca em volta da mesma interface publicada no Railway, nunca uma
cópia dela. Ver também [`desktop/README.md`](../../desktop/README.md) para
como rodar/empacotar/publicar.

> **Linux**: o cliente Linux é outro código, em Rust, em
> [`desktop-linux/`](../../desktop-linux/README.md)
> ([ADR 0007](../adr/0007-desktop-linux-em-rust.md)). Na F1 ele abre a mesma
> página num Chromium em modo app e aplica pelo DevTools (pipe, sem porta) as
> mesmas regras deste documento: origem confiável exata, navegação de fora no
> navegador padrão (só `http`/`https`), só popout `about:blank`, microfone e
> câmera só para a origem confiável, instância única. **Não expõe
> `window.chrome.webview`**: o protocolo de mensagens abaixo não existe lá
> ainda, e a página se comporta como a web (a tela sai pelo portal do Wayland).

## Por que existe

Nenhum navegador oferece "capture só o áudio deste processo" de forma
confiável. O Dispeak web já tenta isolar áudio por janela via
`getDisplayMedia({ windowAudio: "window" })` (ver `media-and-webrtc.md`), mas
isso depende do navegador suportar a faixa de áudio por janela — quando não
suporta, o fallback é "Tela inteira", que inclui outros apps de chamada e todo o resto. O
desktop resolve isso de verdade via WASAPI process loopback.

## Peças e onde ficam

| Peça | Arquivo |
|---|---|
| Só a origem `CONCORD_WEB_URL` fala com o nativo | `desktop/Concord.Desktop/Security/TrustedOriginPolicy.cs` |
| Inicialização do WebView2 (DevTools, permissões, navegação externa) | `desktop/Concord.Desktop/WebViewHost/WebViewHostService.cs` |
| Única janela extra: "Abrir em outra janela" de uma transmissão. Só `about:blank` pedido pela origem confiável (frame de origem), por gesto e com nome `dispeak-popout-…` vira janela do app (WPF + WebView2 no mesmo ambiente, entregue como `NewWindow` para a página manter o opener e desenhar o player por portal); presa em `about:blank`, sem ponte nativa (`IsWebMessageEnabled = false`), sem host object, toda permissão negada, links para o navegador padrão, tela cheia própria no monitor onde está. Todo outro `window.open`/`_blank` continua no navegador padrão | `desktop/Concord.Desktop/WebViewHost/PopoutWindowPolicy.cs` (decisão pura, `PopoutWindowPolicyTests`), `WebViewHost/PopoutHostWindow.cs` |
| Protocolo de mensagens JSON tipadas + validação + rate limit | `desktop/Concord.Desktop/Bridge/NativeMessage*.cs` |
| Roteamento das mensagens (único ponto de entrada/saída) | `desktop/Concord.Desktop/Bridge/WebViewMessageBridge.cs` |
| Transporte de áudio/vídeo nativo→JS (shared buffer, sem base64) | `desktop/Concord.Desktop/Bridge/Native{Audio,Video}Bridge.cs` |
| Layout do shared buffer de vídeo (3 slots, seq-lock, formato BGRA/NV12 por quadro) | `desktop/Concord.Desktop/Bridge/VideoSharedBufferLayout.cs` |
| Video processor D3D11 (recorte, redução, BGRA→NV12 BT.709 limitado) | `desktop/Concord.Desktop/Capture/GpuFrameProcessor.cs` |
| Anel de staging, prioridade de CPU/GPU e diagnóstico da captura | `desktop/Concord.Desktop/Capture/StagingRing.cs`, `Capture/Interop/CapturePriority.cs`, `Capture/CapturePipelineStats.cs` |
| Lista de janelas capturáveis (só sessão do usuário atual) | `desktop/Concord.Desktop/Capture/ProcessEnumerator.cs` |
| Captura de áudio WASAPI por árvore: inclui a janela; na tela exclui só a árvore do navegador do WebView2 (vozes da chamada) | `desktop/Concord.Desktop/Capture/WasapiProcessLoopbackEngine.cs` |
| Vídeo: WGC isolado para janela; DXGI Desktop Duplication para monitor; escala/conversão D3D11 comum. Janela que o WGC recusa (ou Windows sem WGC): `PrintWindow(PW_RENDERFULLCONTENT)` num DIB BGRA, no ritmo do pacer com timer de alta resolução | `desktop/Concord.Desktop/Capture/WgcWindowVideoCaptureEngine.cs` (`StartGdiWindowCapture`) |
| Windows 11 24H2+: `MinUpdateInterval` do WGC no intervalo do fps alvo e regiões sujas (`ReportOnly`); quadro sem mudança não é publicado, mudança recusada pelo pacer sai no quadro seguinte | `desktop/Concord.Desktop/Capture/WgcDirtyRegionGate.cs`, ligado em `WgcWindowVideoCaptureEngine.cs` (`TryLimitUpdatesAndReportDirtyRegions`) |
| Encoder H.264 de hardware (ADR 0005, F0): MFT do driver no device da captura, entrada NV12 por pool de texturas GPU→GPU, Annex B com metadados; lógica pura em Annex B/configuração/pool. Ainda não entra na transmissão | `desktop/Concord.Desktop/Encoding/HardwareH264Encoder.cs`, `Encoding/H264AnnexB.cs`, `Encoding/H264EncoderSettings.cs`, `Encoding/EncoderInputPool.cs`, `Encoding/CodecApi.cs` |
| Sonda isolada do encoder: `--probe-encoder [luid]` num processo filho (10 s), resultado em `%LocalAppData%\Dispeak\encoder-probe.json` por hardware + versão do driver | `desktop/Concord.Desktop/Encoding/EncoderProbe.cs`, `Encoding/EncoderProbeCache.cs`, tratado em `App.xaml.cs` antes da instância única |
| Validação offline (só dev): `CONCORD_ENCODER_DUMP=<arquivo .h264>` grava o bitstream do encoder nativo durante a captura, sem mudar a transmissão | `desktop/Concord.Desktop/Encoding/EncoderDump.cs`, `Configuration/DesktopEnvironment.cs` |
| Orquestra start/stop/lifecycle de uma captura | `desktop/Concord.Desktop/Capture/NativeCaptureCoordinator.cs` |
| Limite de fps pedido por balde de fichas (fonte acima do alvo publica o alvo, não metade da fonte; fonte abaixo do alvo, mesmo em rajadas irregulares, não perde quadro) | `desktop/Concord.Desktop/Capture/FramePacer.cs` |
| Durante a chamada ou a captura: CPU acima do normal e EcoQoS desligado para os processos principal, renderer, GPU e utilitários (rede/áudio) do WebView2, reaplicados a cada `ProcessInfosChanged`; GPU alta (D3DKMT) para o processo de GPU só durante a captura; flags do Chromium contra backgrounding de janela ocluída/escondida — jogo pesado deixava a rede do WebRTC na fila e o ping passava de 500 ms; registrado no trace | `desktop/Concord.Desktop/WebViewHost/WebViewProcessPriority.cs`, ligado em `MainWindow.xaml.cs` |
| URL do backend descoberta em runtime: `GET {CONCORD_WEB_URL}/__dispeak/config` (404 → tenta `/__concord/config` de um frontend antigo) (a mesma `API_URL` da página, ADR 0002); só https, falha não memoriza e tenta de novo; `CONCORD_API_URL` só para desenvolvimento | `desktop/Concord.Desktop/Configuration/BackendEndpoint.cs`, rota em `frontend/worker/runtime-config-endpoint.ts` |
| Versão do frontend + manifesto/apply do executável (Velopack) | `desktop/Concord.Desktop/Updates/*.cs` |
| Uma instância por sessão do Windows: a segunda execução acorda a primeira (inclusive da bandeja) e sai; depois de update do Velopack espera até 10 s a anterior encerrar | `desktop/Concord.Desktop/Shell/SingleInstance.cs`, ligado em `App.xaml.cs` |
| Menu da bandeja: menu nativo do Windows (`TrackPopupMenuEx`) — o painel de ícones ocultos do Windows 11 fica aberto com ele, o que a janela WPF própria não conseguia. Identidade no cabeçalho (logo na variante do tema de apps, "Dispeak  v{versão}", clica e abre), estado (transmitindo/em execução), Abrir, Silenciar microfone e Desativar áudio com ✓, Sair. Claro/escuro seguem o tema de apps do Windows (modo escuro de menus do uxtheme) | `desktop/Concord.Desktop/Shell/TrayMenuModel.cs` (o que mostra), `Shell/NativeTrayMenu.cs` (desenho nativo), ligado em `Shell/TrayIconService.cs` |
| Tela cheia cobre o monitor inteiro (por cima da barra de tarefas); maximizada, a margem compensa o transbordo da janela sem borda, que cortava o rodapé | `desktop/Concord.Desktop/Shell/WindowGeometry.cs`, `MainWindow.xaml.cs` (`EnterFullscreen`, `FitMaximizedContent`) |
| Cantos arredondados da janela no Windows 11 (janela sem moldura fica quadrada por padrão); tirados em tela cheia, e o Windows os tira sozinho ao maximizar | `desktop/Concord.Desktop/Shell/WindowGeometry.cs` (`SetRoundedCorners`), `MainWindow.xaml.cs` |
| Sem conexão: antes da busca de atualização, a tela de início sonda a origem do frontend (`CONCORD_WEB_URL` + `/__dispeak/config`, 5 s; sem adaptador nem tenta). Falhou: mostra "Sem conexão com a internet" ou, com o Windows dizendo que há internet (Network List Manager), "Não foi possível falar com o Dispeak", com contagem, "Tentar agora" e "Fechar"; tenta de novo em 2 s → 4 → 8 → 16 → 30 s (teto), na hora quando o Windows avisa mudança de rede (o intervalo recomeça), e segue a abertura normal quando a origem responde. Navegação do WebView2 que falha por conexão (`CannotConnect`, `HostNameNotResolved`, `Disconnected`, `Timeout`… ou HTTP 5xx) esconde o WebView2 e mostra a mesma tela na janela principal (tema da tela de início, barra de título usável) até recarregar; da segunda falha seguida em diante a recarga também recua. Queda de rede com a página já carregada não recarrega nada (é da reconexão da página) | `desktop/Concord.Desktop/Shell/ConnectivityPolicy.cs` (decisões puras, `ConnectivityGate`; `ConnectivityPolicyTests`), `Shell/ConnectivityProbe.cs` (sonda, NLM, `NetworkChange`), `Shell/ConnectivityCountdown.cs`, ligado em `App.xaml.cs` (`WaitForConnectivityAsync`) e `MainWindow.xaml.cs` (`ShowConnectivityOverlay`) |
| Consumo do bridge no frontend (`window.dispeakDesktop`) | `frontend/app/concord-desktop.ts` |
| Consumo do ring buffer de áudio → `MediaStreamTrack` | `frontend/app/desktop-capture-audio.ts` |
| Consumo do buffer de vídeo → `MediaStreamTrack` | `frontend/app/desktop-capture-video.ts` |
| Ligação no modal de transmissão ("Capturar jogo") | `frontend/app/room-client.tsx` (`startDesktopGameCapture`, `publishCapturedScreenStream`) |
| Manifesto de versão do frontend/app nativo; `linuxDownloadUrl` aponta para o pacote Linux de nome fixo da última release, e o botão "Baixar o app" do site abre um modal com Windows e Linux, o do sistema detectado primeiro (Mac e celular sem botão) | `backend/Endpoints/SystemEndpoints.cs` (`GET /api/app-version`, `GET /api/desktop/manifest`), `backend/Integrations/DesktopFeedService.cs`, `frontend/app/workspace-client/desktop-version.ts` (`detectDesktopPlatform`, `desktopDownloadOptions`), modal `frontend/app/workspace-client/desktop-download-dialog.tsx` |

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
| `capture.state` | nativo → web | `{ state, processId, audioLevel, reason, audioAvailable }`; o `startGameCapture` só resolve em `Capturing` |
| `capture.error` | nativo → web | `{ code, message }` |
| `capture.stats` | nativo → web | `{ sourceFps, publishedFps }` ~1×/s durante a captura (inclusive com 0 quadros): o aviso de gargalo de captura (`nativeSourceExpectsMotion` em `frontend/app/room-client/stream-health.ts`) só vale quando a fonte entrega quadros — jogo em segundo plano ou tela parada não é gargalo |
| `update.available` | nativo → web | `{ version, mandatory }` |
| `update.ready` | nativo → web | `{ version }` |
| `shell.serverContext` | web → nativo | `{ name, avatarUrl }` (barra de título) |
| `shell.callState` | web → nativo | `{ inCall }` — o app só reinicia para atualizar fora de chamada; versões anteriores à 1.0.3 descartam a mensagem |
| `shell.audioState` | web → nativo | `{ micMuted, outputMuted, speaking? }` — o mesmo mudo da barra do app (dentro ou fora de chamada), para o menu da bandeja (`Shell/TrayMenuModel.cs`, lido ao abrir; os itens de microfone/áudio só aparecem em chamada), e se estou falando na chamada, para o selo do ícone (`Shell/TrayIconBadge.cs`: verde falando, vermelho riscado mudo/áudio desativado, só em chamada); `speaking` é opcional; só é postado quando muda |
| `shell.audioCommand` | nativo → web | `{ action: "toggleMic" \| "toggleOutput" }` — o menu da bandeja pede a troca; a página passa por `toggleMicrophoneControl`/`toggleOutputControl` e responde com um `shell.audioState` novo |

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
lock); vídeo usa três slots com seq-lock por slot (layout versão 3: a 2 com
o formato do quadro, 0 = BGRA e 1 = NV12, em `[20..24)` do metadado do slot;
`Bridge/VideoSharedBufferLayout.cs` ↔ `frontend/app/desktop-capture-video.ts`): o
nativo escreve o próximo quadro num slot diferente do que o JS está copiando
(sem tearing), e o JS lê todos os quadros não lidos ainda intactos a cada
tick (um tick atrasado pela thread principal da página não perde quadro). O
JS aceita as versões 1 ("último quadro vence"), 2 (só BGRA, app 1.0.4 e
anteriores) e 3; uma página que só lê a 1 ignora o buffer novo (sem
`capacityBytes`) e uma que só lê a 2 ignora a 3 (em vez de pintar NV12 como
BGRA), então **publique o frontend antes do app desktop**. O cabeçalho do ring de áudio tem 32 bytes (16 nos apps antigos): `[16..20)`
conta as falhas que o Windows sinalizou na captura (`AudioGlitched`). Do lado JS, o áudio alimenta um `AudioWorklet` (que
mantém ~60 ms de folga e ajusta a velocidade de leitura, porque a captura e o `AudioContext` têm relógios diferentes) →
`MediaStreamAudioDestinationNode` → `MediaStreamTrack`; o vídeo alimenta um
`MediaStreamTrackGenerator` (Breakout Box) com `VideoFrame`s construídos a
partir dos bytes NV12 (dois planos em `layout`, `colorSpace` BT.709 limitado)
ou BGRA (`alpha: "discard"`), conforme o formato do slot (`nativeVideoFrameInit`).
Com a fonte parada (janela sem mudar: o WGC só entrega quadro quando o conteúdo muda), o último
quadro é reenviado a cada `IDLE_REPEAT_MS` (250 ms), abaixo dos 1,5 s em que quem assiste
mostraria "Carregando…" (`STREAM_STALL_LOADING_MS`). Janela minimizada é outro caso: o
`capture.stats` leva `sourceMinimized` (`IsIconic` da janela alvo, a cada ~1 s), a página
avisa a sala por `screen_source_state` e quem assiste vê "{nome} minimizou a janela
transmitida" no lugar do carregando.
As duas faixas resultantes entram no transporte de
tela do `RoomClient`: SFU quando configurado, mesh P2P como fallback.

O caminho de vídeo limita os quadros pelo relógio da fonte (QPC no DXGI e
`SystemRelativeTime` no WGC), reduz para o tamanho solicitado e converte BGRA→NV12 no
video processor D3D11 (`Capture/GpuFrameProcessor.cs`) **antes** da leitura
GPU→CPU. Sem a conversão na GPU, o Chromium convertia BGRA→NV12 na CPU antes
do encoder de hardware: medido no app 1.0.4 (i5-7400 + GTX 1650, CS2), NVENC
a 1–2% de uso, CPU em 100% e o renderer do WebView2 em ~15%, e o WebRTC
(perfil de jogo, `maintain-framerate`) cortava a resolução. Cor: entrada RGB
de faixa completa (`DXGI_COLOR_SPACE_RGB_FULL_G22_NONE_P709`), saída
`YCBCR_STUDIO_G22_LEFT_P709`; sem isso o driver NVIDIA entrega faixa completa
(imagem estourada) e o padrão da API é BT.601. Fallback para BGRA, uma vez por
captura: device sem `ID3D11VideoDevice` (o WARP, por exemplo), driver que não
aceita NV12 na saída ou a conversão de espaço de cor, ou qualquer exceção no
caminho NV12 (aviso no trace). `CONCORD_CAPTURE_NV12=0` força BGRA para
comparar. O device de captura é criado com `VideoSupport` e, se o driver
recusar a flag, sem ela. A leitura não bloqueia a captura (correção do
engasgo com jogo pesado, quando GPU e CPU ficam perto de 100%):

- **Anel de staging** (`Capture/StagingRing.cs`, 3 slots). O quadro N é
  copiado para um slot livre, a cópia é submetida com `Flush` e o quadro do
  DXGI é devolvido (`ReleaseFrame`) na hora. Os slots pendentes são mapeados
  com `MapFlags.DoNotWait`, do mais antigo para o mais novo, só quando a GPU
  já terminou. Antes, cada quadro fazia um `Map` síncrono logo após a cópia:
  a thread ficava parada atrás do quadro inteiro do jogo na fila da GPU,
  segurando o quadro do DXGI, e captura, espera e cópias se somavam em série.
  O `Map` bloqueante sobra só com o anel cheio (a GPU está 3 quadros atrás),
  e mesmo assim antes do próximo `AcquireNextFrame`, nunca com um quadro
  adquirido na mão.
- **Prioridade** (`Capture/Interop/CapturePriority.cs`). A thread de captura
  é dedicada (não é do pool) e fica registrada no MMCSS "Capture". O device
  de captura usa `IDXGIDevice.SetGPUThreadPriority(7)`, e o processo sobe a
  classe de escalonamento de GPU para HIGH durante a captura
  (`D3DKMTSetProcessSchedulingPriorityClass`, restaurada no stop). REALTIME
  exigiria administrador. Tudo é melhor esforço: se o Windows recusar, a
  captura segue na prioridade normal.
- **Menos cópias**. O quadro vai da memória mapeada direto para o shared
  buffer (`Capture/MappedMemory.cs`, sem o `byte[]` intermediário), com o
  pitch da textura. `VideoFrameCaptured.Pixels` só vale durante o evento, e o
  stride é `Pixels.Length / linhas` (`Height` em BGRA, `Height·3/2` em NV12:
  plano Y e, em `stride·Height`, o plano UV com o mesmo pitch). O `VideoFrame`
  recebe o `stride` em `layout`. A heurística de quadro protegido olha só o
  plano Y no NV12 (`IsLikelyBlankLuma`).
- **Diagnóstico**. `CONCORD_CAPTURE_TRACE=1` grava um resumo por segundo
  (`Capture/CapturePipelineStats.cs`) em
  `%LocalAppData%\Dispeak\capture-trace.log`. Desligado por padrão.

O consumidor JS mantém no máximo um lote de `VideoFrame`s pendente e libera
cada `CoreWebView2SharedBuffer` ao trocar ou parar a faixa.

O WASAPI opera em modo orientado a evento, já solicita float32 estéreo/48 kHz
(formato do AudioWorklet/WebRTC) e reutiliza arrays do pool. O medidor visual
é publicado no máximo 10 vezes por segundo; amostras de áudio continuam sem
essa limitação. Mensagens nativas para o WebView2 são enfileiradas no
dispatcher, nunca bloqueiam a thread de captura esperando a UI.

## Isolamento do áudio — como é garantido estruturalmente

`WasapiProcessLoopbackEngine` só ativa
`AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK`. Para janela usa
`PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE` contra o PID validado; para
tela inteira usa `EXCLUDE_TARGET_PROCESS_TREE` contra o processo do navegador do
WebView2 (`CoreWebView2.BrowserProcessId`, lido em `MainWindow.xaml.cs`),
capturando o sistema sem devolver a chamada para a transmissão. Não exclui a
árvore do Dispeak.exe: até 2026-11-11 excluía, e tudo o que o app abriu ia junto
(o navegador padrão aberto por um link do chat, quando ainda não estava
rodando, nasce filho do Dispeak.exe e a tela saía sem o som dele, sem aviso).
Sem o PID do WebView2, o coordenador volta à exclusão ampla.
`NativeCaptureCoordinator` nunca aceita um
`processId` que não veio da última enumeração de janelas da sessão atual
(`ProcessEnumerator`), então o JS não pode "adivinhar" um PID de outro
usuário ou sessão. Falha/Windows antigo degrada para vídeo sem áudio e não
derruba a transmissão. Ver `NativeCaptureCoordinatorTests`.

## Atualização — quem decide "agora é seguro"

- **Frontend (web)**: o desktop nunca recarrega o WebView2 sozinho. Ele só
  detecta versão nova (`/api/app-version`) e emite `update.available`; o
  React, que já sabe se o usuário está numa chamada, decide a hora de
  `location.reload()`.
- **App nativo, na abertura** (desde 2026-11-01): antes da janela principal, a
  tela de início (`Shell/SplashWindow.xaml`, fluxo em `Updates/StartupUpdateFlow.cs`)
  procura versão nova (até 6 s), baixa com progresso, valida o SHA-256 e instala
  reabrindo o app — na abertura não há chamada nem captura. Antes disso a origem
  do frontend precisa responder (sem conexão, a tela de início espera e tenta de
  novo; ver "Sem conexão" na tabela acima). Manifesto sem resposta, feed
  inválido ou falha, abre a versão atual. A janela principal carrega a página
  camuflada pelo DWM atrás da tela de início (o WebView2 não navega numa janela
  escondida) e aparece quando a página termina de carregar (máx. 20 s). O tema da
  tela de início é o último que a página usou (`Shell/SplashTheme.cs`).
  **A troca é sempre silenciosa** (desde 2026-11-05): `WaitExitThenApplyUpdates(silent: true,
  restart: true)` e o app encerra depois de mostrar "Instalando atualização…"; antes,
  `ApplyUpdatesAndRestart` abria a janela de progresso do Velopack por cima. A versão
  reaberta mostra "Atualizado para a versão X" (`WithRestarted` → `SplashCopy.For`).
  Entre o app sair e reabrir, a troca dos arquivos roda sem janela (segundos).
- **Logo por tema** (`Shell/BrandIcon.cs`): no escuro entra `Assets/concord-dark.ico`
  (mesma escala de verde-oliva de `frontend/public/concord-mark-dark.png`; a perninha de baixo
  do original some em fundo escuro). Tela de início segue o tema da
  página, e o menu nativo da bandeja, o tema de apps do Windows; ícone da bandeja e da janela seguem o tema da barra de tarefas e trocam com
  ela. O ícone do .exe e do atalho (barra de tarefas, busca do Windows) não troca por
  tema, então é `Assets/concord-app.ico`: uma escala intermediária visível em fundo
  claro e escuro (`ApplicationIcon` e `--icon` em `desktop/publish.ps1`).
- **App nativo, com o app aberto**: `DesktopUpdateService` baixa e valida SHA-256 em segundo
  plano a cada 30 min e emite `update.ready`; arma a troca para o próximo
  fechamento (`ApplyOnNextRestartAsync`) se `NativeCaptureCoordinator.IsCapturing`
  é falso. Se o usuário só fecha no X (bandeja), a troca acontece na próxima abertura.
- **App nativo, ao trazer a janela de volta** (1.0.3+): abrir pela bandeja ou rodar o
  Dispeak de novo com uma atualização já baixada mostra "Instalando atualização…" e
  reabre atualizado (`MainWindow.TryInstallReadyUpdate`) — só se a página informou
  `shell.callState` sem chamada e não há captura. Página antiga (sem `callState`): nunca.
- **Faixa "Atualizar" da web** (`desktop-update-banner.tsx`): só para versões
  anteriores à 1.0.3, que não se atualizam sozinhas.

## Ameaça modelada: página comprometida dentro do WebView2

Ver o cabeçalho de `Security/TrustedOriginPolicy.cs`. Resumo: mesmo que a
origem confiável sofra um XSS, o pior que ela consegue é (a) listar janelas
da própria sessão do usuário — nada sensível além do que o Alt+Tab já
mostra — e (b) iniciar uma captura de áudio/vídeo de um processo que o
próprio usuário já pode ver na tela. Não há acesso a arquivo, terminal,
outro processo arbitrário, nem a uma origem diferente da confiável. Desde
2026-11-09 ela também pode (c) abrir janelas do app em `about:blank` com o nome
`dispeak-popout-…` (só por gesto do usuário); essas janelas não navegam para
lugar nenhum, não falam com o nativo e não recebem permissão alguma
(`PopoutWindowPolicy`).

## Limitações conhecidas

- Exige Windows 10 build 20348+ para captura de áudio por processo.
- Jogos com tela cheia exclusiva, anti-cheat ou DRM podem recusar a captura
  de janela; o app detecta (heurística de quadro em branco persistente) e
  avisa via `capture.error`, não tenta contornar.
- Vídeo é capturado pelo DXGI na resolução do monitor, mas janela/área é
  recortada e reduzida na GPU para o limite pedido (normalmente 1080p) antes
  da leitura para CPU. O WebRTC ainda aplica seu orçamento de bitrate e pode
  reduzir resolução em rede congestionada.
- Ainda há uma fronteira GPU→CPU→shared buffer→`VideoFrame` (em NV12, 1,5
  B/px, sem conversão de cor na CPU; em BGRA só no fallback). O SFU
  elimina encode/upload por espectador, mas não essa cópia local. O WebView2
  não expõe ponte de textura para o encoder do Chromium; o caminho decidido é
  codificar no nativo e trocar o conteúdo na Encoded Transform
  ([ADR 0005](../adr/0005-codificacao-nativa-da-tela-no-desktop.md)). A F0
  (encoder + sonda, validados offline) existe; a transmissão ainda não o usa.
- Casca de UI é WPF, não WinUI3 — trocada depois de bugs reais do
  WindowsAppSDK (build fora do Visual Studio completo, dependência frágil do
  Windows App Runtime instalado na máquina do usuário). WPF builda com
  `dotnet build`/`dotnet publish` puro e é totalmente self-contained, sem
  runtime externo — ver "Por que WPF, não WinUI3" em `desktop/README.md`.
- A cor do NV12 foi conferida contra BT.709 de faixa limitada no video
  processor de uma GTX 1650 (`GpuFrameProcessorTests`, que roda em todo
  adaptador de hardware da máquina). Outros drivers (Intel, AMD) só se provam
  rodando esse teste neles ou transmitindo de verdade.
- O app inteiro compila limpo e os 297 testes passam com `dotnet
  build`/`dotnet test` puro; a instalação real via `vpk`/Velopack foi testada
  e abre a janela sem nenhuma dependência de runtime pré-instalada. O que
  ainda não foi validado com hardware real: WASAPI process loopback contra um
  jogo de verdade tocando áudio, e DXGI Desktop Duplication contra uma janela
  de jogo real — ver "O que ainda precisa de verificação manual" em
  `desktop/README.md`.

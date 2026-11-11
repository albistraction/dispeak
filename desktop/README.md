# Dispeak Desktop

Cliente nativo Windows do Dispeak: C#/.NET 8, **WPF** e Microsoft Edge
WebView2. Carrega a mesma interface publicada no Railway
(`CONCORD_WEB_URL`) — **não é uma reimplementação do frontend**, é uma casca
nativa em volta dele — e adiciona captura de jogo isolada por processo, algo
que nenhum navegador expõe hoje.

Ler antes de mexer aqui: [`docs/agent-index/desktop.md`](../docs/agent-index/desktop.md)
(contratos, protocolo de mensagens, ameaças) e o [`README.md`](../README.md)
principal (visão geral do produto).

## Por que existe

O backend nunca vê mídia (ver `AGENTS.md`) — isso continua valendo aqui. O
desktop só existe porque **nenhum navegador** oferece "capture só o áudio
deste processo, não o Windows inteiro". A versão web (`getDisplayMedia` com
`windowAudio`) já tenta isolar o áudio por janela e funciona quando o
navegador suporta; o desktop é o caminho garantido para quando ele não
suporta.

## Por que WPF, não WinUI3

A primeira versão deste app era WinUI3. Foi trocada para WPF depois de bater,
de verdade, em três problemas reais e sérios do WinUI3/WindowsAppSDK que não
existem em WPF:

1. `dotnet build`/`dotnet publish` sozinho **não funciona** para WinUI3 —
   falta `Microsoft.Build.Packaging.Pri.Tasks.dll`, que só vem com o MSBuild
   completo da Visual Studio, não com o `dotnet` CLI. Exige instalar o Build
   Tools for Visual Studio (~14GB) só para compilar.
2. Empacotar o app *self-contained* (sem depender de nada pré-instalado na
   máquina do usuário) tem um bug real de extração (`MsixContent`) fora do
   ambiente de build completo da Visual Studio, e mesmo contornando isso, o
   app crashava na abertura (`0xc000027b` em `Microsoft.ui.xaml.dll`).
3. *Framework-dependent* (a alternativa) exige o usuário ter o **Windows App
   Runtime** na versão certa instalada — e isso trava com facilidade: uma
   máquina com várias gerações do runtime instaladas (1.6, 1.7, 1.8, 2.x) faz
   o bootstrap simplesmente não encontrar a versão certa, com um erro só
   visível no Log de Eventos do Windows, nunca no próprio app.

WPF é parte do próprio .NET: `dotnet publish --self-contained` já basta,
zero bootstrap, zero dependência externa — exatamente o modelo "baixa e
funciona". `Microsoft.Web.WebView2.Wpf` é o mesmo controle
WebView2 usado por incontáveis apps de produção há anos. Todo o resto do
projeto (captura WASAPI, DXGI/D3D11, protocolo de mensagens,
updater) é C# puro, independente de framework de UI, e não mudou nada nessa
troca.

## Estrutura

```text
desktop/
  Concord.Desktop/            # o app em si (WPF + WebView2)
    App.xaml(.cs)              # entrada da aplicação — chama VelopackApp.Build().Run() antes de tudo
    MainWindow.xaml(.cs)        # janela principal, hospeda o WebView2, liga tudo
    WebViewHost/                 # inicialização do CoreWebView2, política de navegação/permissão;
                                 # PopoutWindowPolicy/PopoutHostWindow: a única janela extra, a de
                                 # "Abrir em outra janela" de uma transmissão (about:blank da origem
                                 # confiável); todo outro window.open vai para o navegador padrão
    Capture/                      # WASAPI (áudio) + DXGI/D3D11 (vídeo)
      Interop/                      # P/Invoke cru isolado (WASAPI, ponte D3D11↔WinRT)
    Bridge/                        # mensagens JSON tipadas + shared buffers de áudio/vídeo
    Encoding/                      # encoder H.264 de hardware (Media Foundation) e sonda --probe-encoder — ADR 0005
    Updates/                        # versão do frontend + manifesto/Velopack do executável
    Security/                       # TrustedOriginPolicy — única fonte de verdade sobre origem confiável
  Concord.Desktop.Tests/       # xunit — origem, protocolo, versões, captura (com fakes)
```

## Rodar em desenvolvimento

Requer Windows 10 22H2+ (build 20348+) ou Windows 11 e **.NET 8 SDK**
(`winget install Microsoft.DotNet.SDK.8`) — só isso. Sem Visual Studio, sem
Build Tools, sem Windows SDK separado.

```powershell
cd desktop\Concord.Desktop
$env:CONCORD_WEB_URL = "http://localhost:3000"   # aponte pro frontend local
$env:CONCORD_API_URL = "http://localhost:8080"   # opcional: sem ela, o app lê a API_URL do frontend em /__dispeak/config
dotnet run -r win-x64
```

Cookies/sessão persistem entre execuções em
`%LocalAppData%\Dispeak\WebView2`. Para depurar o HTML/JS de dentro do
próprio app, rode uma build `Debug` (DevTools ligado automaticamente) — em
`Release`, DevTools só liga com `CONCORD_DESKTOP_DEVTOOLS=1` explícito.

## Testes

```powershell
cd desktop\Concord.Desktop.Tests
dotnet test
```

Simples assim — plain `dotnet test`, sem workaround nenhum. Cobre: validação
de origem (`TrustedOriginPolicyTests`), protocolo de mensagens e limite de
taxa (`NativeMessageValidatorTests`), comparação de versão/manifesto
(`SemVerAndManifestTests`), decisão de quando aplicar atualização nativa
(`DesktopUpdateServiceTests`), conversão de formato de áudio
(`AudioFormatConverterTests`) e o ciclo de vida da captura — start/stop/
cleanup, duas capturas simultâneas, parada atrasada não derruba uma captura
mais nova, e a garantia estrutural de que janela inclui só o processo escolhido
e tela inteira exclui só a árvore do navegador do WebView2 — em `NativeCaptureCoordinatorTests`, com
fakes de WASAPI/DXGI (nada de COM real roda em teste). Também cobre o anel de
staging (`StagingRingTests`), o layout do shared buffer de vídeo
(`VideoSharedBufferLayoutTests`) e o resumo de diagnóstico da captura
(`CapturePipelineStatsTests`). A conversão BGRA→NV12 do video processor
(`GpuFrameProcessorTests`) roda de verdade no adaptador de hardware da máquina
e confere a cor (BT.709, faixa limitada); o WARP não tem video processor, então
numa máquina sem GPU esse teste só registra "NÃO VERIFICADO" na saída. O mesmo
vale para o encoder H.264 de hardware (`HardwareH264EncoderTests`: IDR inicial com
SPS/PPS, saída em ordem de captura, IDR sob pedido, troca de bitrate, e a sonda
`--probe-encoder` num processo filho de verdade). A lógica pura do encoder tem
testes próprios (`H264AnnexBTests`, `H264EncoderSettingsTests`,
`EncoderInputPoolTests`, `EncoderProbeCacheTests`), como o descarte de quadro
sem mudança do WGC (`WgcDirtyRegionGateTests`) e o recorte do fallback GDI
(`WgcGdiCaptureRectTests`). 297 testes, todos passando.

## Pipeline de mídia e desempenho

- A janela usa Windows Graphics Capture (WGC), que entrega somente o conteúdo
  do aplicativo mesmo quando outro programa está por cima. O monitor inteiro
  usa DXGI Desktop Duplication, preservando o caminho de maior desempenho.
- Recorte, redução até o limite solicitado (normalmente 1080p) e conversão
  BGRA→NV12 (BT.709, faixa limitada) acontecem no video processor D3D11
  (`Capture/GpuFrameProcessor.cs`). Só a imagem final cruza GPU→CPU, em NV12
  (1,5 B/px em vez de 4), e o Chromium entrega o NV12 direto ao encoder sem
  converter na CPU. Medido antes (app 1.0.4, i5-7400 + GTX 1650, CS2): NVENC
  a 1–2% de uso e CPU em 100%, com o renderer do WebView2 em ~15% fazendo
  essa conversão; o WebRTC cortava a resolução por CPU.
- Fallback para BGRA, decidido uma vez por captura: driver sem saída NV12 no
  video processor (`CheckVideoProcessorFormat`/`CheckFormatSupport`/
  `CheckVideoProcessorFormatConversion`), device sem `ID3D11VideoDevice` ou
  qualquer falha no caminho NV12 → o resto da captura segue em BGRA, como até
  a 1.0.4 (aviso no trace). `CONCORD_CAPTURE_NV12=0` força BGRA, para comparar.
- A leitura GPU→CPU nunca bloqueia a captura: um anel de 3 texturas de
  staging (`StagingRing`) recebe a cópia do quadro N, o quadro do DXGI é
  devolvido na hora, e os slots são mapeados com `DoNotWait` só quando a GPU
  já terminou. A thread de captura é dedicada, registrada no MMCSS
  ("Capture"), e o device de captura e o processo sobem a prioridade de GPU
  (`SetGPUThreadPriority(7)`, classe de escalonamento HIGH) durante a
  captura. Sem isso, um jogo com GPU/CPU perto de 100% fazia cada quadro
  esperar o quadro inteiro do jogo num `Map` síncrono.
- O quadro vai da memória mapeada direto para o shared buffer (sem `byte[]`
  intermediário), com o pitch da textura; o `VideoFrame` recebe o `stride`.
- O pacing de 30 fps usa a frequência real do QPC informada pelo sistema.
  `LastPresentTime` do DXGI não é `TimeSpan.Ticks`.
- O bridge usa shared buffers do WebView2 sem base64. O de vídeo (layout
  versão 3, `VideoSharedBufferLayout`: a 2 com o formato BGRA/NV12 por quadro
  no metadado do slot) tem 3 slots com seq-lock por slot: o
  JS nunca lê um quadro rasgado e um tick atrasado do timer lê os quadros que
  ficaram em vez de perdê-los. O JS remove listeners e chama
  `chrome.webview.releaseBuffer` ao trocar/parar uma captura, mantendo
  somente um write de vídeo pendente para evitar fila e latência acumulada.
- Diagnóstico de desempenho: com `CONCORD_CAPTURE_TRACE=1`, a captura grava
  por segundo, em `%LocalAppData%\Dispeak\capture-trace.log`, os quadros
  publicados, o tempo de GPU de cada cópia, o tempo bloqueado com o anel
  cheio e o tempo de publicação. Desligado por padrão; nada sai da máquina.
  O início da captura registra o video processor escolhido (por exemplo
  `Video processor: 1920x1080 B8G8R8A8_UNorm → 1920x1080 NV12 (conversão na
  GPU, BT.709 faixa limitada)`) ou o motivo do fallback para BGRA.
- O áudio WASAPI é orientado a evento e já entra como float32 estéreo/48 kHz.
  Janela inclui a árvore do aplicativo; tela inteira exclui só a árvore do
  navegador do WebView2 (as vozes da chamada), não o que o Dispeak abriu.
  Se o Windows não oferecer process loopback, o vídeo inicia sem áudio em vez
  de falhar por inteiro;
  o medidor de nível é limitado a 10 Hz e o envio de amostras continua em
  tempo real. Mensagens de estado são enfileiradas na UI, nunca bloqueiam a
  thread de mídia.

O limite restante é local: cada quadro ainda faz uma leitura GPU→CPU (já em
NV12) e uma cópia para `VideoFrame` dentro do WebView2. A transmissão de tela agora usa Cloudflare
Realtime SFU quando configurado, portanto cada espectador **não** adiciona
outro encode/upload no transmissor. O WebView2 não oferece ponte de textura
para o encoder do Chromium; a saída escolhida é codificar no nativo e trocar o
conteúdo dos quadros na Encoded Transform da página
([ADR 0005](../docs/adr/0005-codificacao-nativa-da-tela-no-desktop.md)). A
fase F0 (encoder e sonda, validados offline) está abaixo; a transmissão ainda
não usa o encoder nativo.

### Encoder H.264 de hardware nativo (ADR 0005, fase F0)

- `Encoding/HardwareH264Encoder.cs`: MFT de hardware do driver (`MFTEnum2` com
  `MFT_ENUM_FLAG_HARDWARE | SORTANDFILTER`, NV12 → H.264, filtrado por
  `MFT_ENUM_ADAPTER_LUID` do adaptador da captura), assíncrono, com
  `IMFDXGIDeviceManager` no **mesmo device da captura** (multithread
  protegido). A entrada é a saída NV12 do `GpuFrameProcessor`, copiada GPU→GPU
  para um pool de 4 texturas (`EncoderInputPool`) e entregue por
  `MFCreateDXGISurfaceBuffer` — sem `Map`, sem CPU. Baixa latência, CBR com
  buffer de ~1 quadro (em bytes, como o H.264 do Media Foundation pede), sem
  quadros B, GOP infinito, `RequestKeyframe()` e `SetBitrate()` em execução.
  Saída: unidades de acesso Annex B com sequência, horário de captura (µs),
  IDR, largura e altura (`EncodedAccessUnit`).
- `Encoding/EncoderProbe.cs`: `Dispeak.exe --probe-encoder [luid]`
  roda sem janela, ativa o MFT em cada perfil (constrained baseline, main,
  high), codifica 30 quadros sintéticos por perfil e imprime uma linha de JSON.
  O app roda isso num processo filho (10 s de limite) e guarda o resultado em
  `%LocalAppData%\Dispeak\encoder-probe.json`, chaveado por fabricante,
  dispositivo, subsistema, revisão e versão do driver (o LUID muda a cada boot,
  então não serve de chave).
- Validação offline, só desenvolvimento: com
  `CONCORD_ENCODER_DUMP=<caminho .h264>`, toda captura com NV12 ativo também
  alimenta o encoder e grava o bitstream bruto (6 Mbps CBR, constrained
  baseline, um IDR pedido a cada 10 s). A transmissão segue pelo caminho de
  sempre; falha no encoder só desliga o dump. O trace
  (`CONCORD_CAPTURE_TRACE=1`) registra o MFT escolhido, a sonda e o resumo do
  dump.

```powershell
# sonda (pipe para ver a saída de um app WinExe)
.\Dispeak.exe --probe-encoder | Write-Output

# dump: transmita uma janela ou a tela por alguns segundos e pare
$env:CONCORD_ENCODER_DUMP = "$env:TEMP\dispeak.h264"
$env:CONCORD_CAPTURE_TRACE = "1"
dotnet run -r win-x64
# depois: ffplay "$env:TEMP\dispeak.h264"   (ou VLC, ou ffprobe -show_frames para conferir os IDR)
```

## Publicar o app desktop pela primeira vez (passo a passo)

### 0. Pré-requisitos, uma vez só

- Windows 10/11 com **.NET 8 SDK** (`winget install Microsoft.DotNet.SDK.8`).
- Ferramenta de linha de comando do Velopack: `dotnet tool install -g vpk`.
- Um **certificado de assinatura de código** (Authenticode). Sem ele o
  instalador funciona, mas o Windows SmartScreen assusta usuários novos com
  "Windows protegeu seu PC". Opções, da mais simples à mais barata:
  - **OV (Organization Validation)**: ~US$70–300/ano, provedores como
    SSL.com, Certum, Sectigo. Precisa de CNPJ/registro de empresa validável.
  - **EV (Extended Validation)**: mais caro, mas ganha reputação SmartScreen
    quase imediata (OV precisa acumular downloads/tempo para "esquentar").
  - Sem orçamento agora: publique sem assinar para testes internos, mas
    **não distribua publicamente** um `.exe` não assinado — é exatamente o
    tipo de coisa que o requisito "nunca instalar pacote não assinado" deste
    projeto existe para evitar do lado do updater; a distribuição inicial
    sem assinatura só é aceitável enquanto só você/testers instalam manualmente.
- Um repositório no GitHub (pode ser privado) só para hospedar os releases,
  ex. `sua-org/concord-desktop-releases` — **separado** do código-fonte, para
  não poluir o histórico do repo principal com binários grandes a cada versão.
  Gere um **Personal Access Token** com escopo `repo` (ou `contents:write`
  se for fine-grained) para o `vpk upload github` conseguir publicar.

### 1. Build + empacotamento

```powershell
cd desktop\Concord.Desktop
dotnet publish -c Release -r win-x64 --self-contained true -o publish\win-x64
vpk pack `
  --packId ConcordDesktop `
  --packVersion 1.0.0 `
  --packDir publish\win-x64 `
  --mainExe Dispeak.exe `
  --signParams "/a /fd sha256 /tr http://timestamp.digicert.com /td sha256"
```

`--signParams` são os argumentos passados ao `signtool` do Windows SDK
internamente pelo `vpk` para assinar o instalador e o `.exe` — ajuste
conforme o seu certificado (se estiver num token USB/HSM, normalmente basta
`/a` para o Windows escolher o certificado certo automaticamente; se for um
`.pfx` em arquivo, use `/f caminho.pfx /p senha` em vez de `/a`). Sem
`--signParams`, o `vpk` empacota sem assinar — não distribua esse resultado.

Isso gera, dentro de `Releases\`: `ConcordDesktop-win-Setup.exe` (o
instalador), `ConcordDesktop-win-Portable.zip`, um arquivo `RELEASES`, e um
ou mais `.nupkg` (pacote completo + delta a partir da versão anterior, se
houver uma no histórico local do `vpk`).

### 2. Publicar no GitHub Releases

```powershell
vpk upload github `
  --repoUrl https://github.com/sua-org/concord-desktop-releases `
  --token $env:GITHUB_TOKEN `
  --tag v1.0.0 `
  --publish
```

Isso cria a release no GitHub e sobe **todos** os arquivos gerados pelo
`vpk pack` como assets — é importante usar este comando (ou subir os
arquivos manualmente, todos juntos, na mesma release) em vez de só o
`.exe`, porque `VelopackNativeUpdater` (via `Velopack.Sources.SimpleWebSource`, no endereço de `DESKTOP_FEED_URL`)
espera encontrar o arquivo `RELEASES` e os `.nupkg` ao lado do instalador
para descobrir e aplicar atualizações incrementais.

### 3. Apontar o backend (uma vez só)

No serviço **backend** do Railway, uma única variável:

- `DESKTOP_FEED_URL` — a pasta https do feed Velopack (onde estão `releases.win.json` e os
  `.nupkg`). No GitHub Releases: `https://github.com/<dono>/<repo>/releases/latest/download/`.

Só isso. O backend lê o `releases.win.json` (cache de 5 min) e monta o manifesto sozinho:
versão = maior pacote completo, hash = SHA-256 desse pacote, instalador =
`ConcordDesktop-win-Setup.exe` na mesma pasta. Publicar uma versão nova é só subir a release —
nada muda no Railway. Opcional: `DESKTOP_MANDATORY=true` para forçar a atualização.

O app também não tem endereço nenhum embutido: recebe o `feedUrl` do manifesto. Trocar onde os
releases moram (outro repo, R2, qualquer host estático) é trocar essa variável, sem rebuild.
O repositório de releases precisa ser **público**: o app baixa sem token. Nenhuma credencial
(o `GITHUB_TOKEN` do passo 2) entra no Railway nem chega ao cliente.

### 4. Atalho: `publish.ps1`

```powershell
cd desktop
.\publish.ps1 -Version 0.7.41 -OutputDir C:\caminho\dos\releases
```

Faz o passo 1 com a versão certa no assembly (`-p:Version` — sem isso todo build se apresenta
como 1.0.0 e nunca parece "mais novo" que o manifesto).

### 5. Testar antes de distribuir

Instale o `ConcordDesktop-win-Setup.exe` gerado numa máquina limpa (ou VM).
Ele instala em `%LocalAppData%\ConcordDesktop` e cria atalho no menu
iniciar/área de trabalho — **não precisa admin**, e **não precisa de nenhum
runtime pré-instalado** (o app é totalmente self-contained). Depois, publique
uma versão `1.0.1` repetindo os passos 1–3 e confirme que o app já instalado
detecta, baixa e aplica a atualização sozinho (o `vpk pack` da segunda versão
já gera automaticamente um pacote delta a partir da primeira).

Ao abrir, a tela de início procura versão nova, baixa com progresso, valida o
SHA-256 e instala reabrindo o app (sem rede ou com falha, abre a versão atual).
Com o app aberto, ele verifica `/api/desktop/manifest` a cada 30 minutos, baixa
em segundo plano e troca o executável no próximo fechamento ou na próxima
abertura — nunca enquanto `NativeCaptureCoordinator.IsCapturing` é verdadeiro.

## Publicar uma atualização web

Nenhuma ação extra: é o deploy normal do frontend no Railway. O WebView2
sempre carrega `CONCORD_WEB_URL` ao vivo; o app só usa `/api/app-version`
para saber que existe um build novo e mostrar isso para o próprio frontend
decidir a hora de se recarregar (ele sabe se você está numa chamada, o
desktop não tem essa informação sozinho).

## Verificado nesta sessão (Windows 11, .NET 8 SDK, nada mais)

- `dotnet build` e `dotnet test` (plain, sem workaround) — **92 testes,
  todos passando, ~250ms**.
- `dotnet publish --self-contained` + `vpk pack` — instalador gerado.
- Instalação real via `ConcordDesktop-win-Setup.exe`: instala em
  `%LocalAppData%\ConcordDesktop`, sem admin, cria atalhos, **abre a janela
  "Dispeak" com sucesso, processo responsivo, sem nenhum runtime externo
  instalado além do próprio pacote**.

No processo, encontrar e corrigir bugs reais que só compilar/rodar de
verdade revela (nomes de API errados, um `TextBlock.Background` que não
existe, o tipo certo de `CoreWebView2SharedBuffer.Buffer` para cada host,
etc.) — a lista completa está no histórico do repositório.

## O que ainda precisa de verificação manual (comportamento em runtime, não build)

1. **`Capture/WasapiProcessLoopbackEngine.cs` + `Capture/Interop/WasapiInterop.cs`** —
   compila limpo, mas o layout do `PROPVARIANT`/união de ativação do
   `AUDIOCLIENT_ACTIVATION_PARAMS` só é validado de verdade rodando contra um
   jogo real tocando áudio (COM cru, sem binding gerenciado oficial — um erro
   de layout não dá erro de compilação, dá `HRESULT` de falha ou pior, dado
   incorreto silencioso).
2. **`Capture/WgcWindowVideoCaptureEngine.cs` + `Capture/Interop/Direct3D11Interop.cs`** —
   compila limpo, mas os caminhos WGC/DXGI/D3D11 só se provam capturando uma janela
   real em GPUs/drivers diferentes, incluindo jogo com exclusão de captura
   ativada (heurística de quadro em branco), janela coberta e monitor real.
3. ~~O fluxo completo de captura de jogo...~~ **Testado ponta a ponta nesta
   sessão** (tela inteira e janela, com espectador real). Encontrou e corrigiu
   3 bugs reais que só apareciam em runtime: (a) `capture.listProcesses`/
   `native.capabilities`/todo o bridge nativo↔web silenciosamente descartado
   por dupla serialização JSON (`postMessage(JSON.stringify(...))` num lado,
   `JSON.parse(event.data)` no outro — o WebView2 já serializa/desserializa
   sozinho nos dois sentidos); (b) `GetTextureFromSurface` usava
   `Marshal.GetIUnknownForObject`/`GetObjectForIUnknown` (a amostra clássica
   de antes do CsWinRT existir) pra extrair a textura do `IDirect3DSurface`,
   lançando `InvalidCastException` ("Invalid cast from 'IInspectable'") em
   todo quadro — trocado por `surface.As<IDirect3DDxgiInterfaceAccess>()`
   (a forma correta do CsWinRT); (c) o mesmo bug de (a) se repetia em
   `additionalData` de `PostSharedBufferToScript` (vídeo e áudio) — também
   chega já desserializado, um `JSON.parse` em cima lançava sempre. Ver
   histórico de commits desta sessão para o diagnóstico completo.
4. Assinatura de código e o fluxo real de `vpk upload github` (passos 1–3 da
   seção de publicação) foram escritos e documentados, mas não executados de
   ponta a ponta (exigem um certificado e um repositório de releases reais).
5. **`WebViewHost/PopoutHostWindow.cs`** (2026-11-09) — a decisão de quando abrir
   a janela de transmissão tem teste (`PopoutWindowPolicyTests`), mas a janela em si
   (WebView2 entregue como `NewWindow` com deferral, portal da página nela, tela
   cheia no segundo monitor) só se prova abrindo uma transmissão real no app.

## Captura de tela inteira: DXGI Desktop Duplication, não WGC

"Tela inteira" (monitor) inicialmente usava Windows Graphics Capture (WGC),
igual à captura de janela. Isso causava dois problemas confirmados só em
captura de monitor inteiro (nunca em janela): o contorno amarelo de "isto
está sendo capturado" (feature própria do WGC,
`GraphicsCaptureSession.IsBorderRequired`) e o cursor do mouse engasgando no
sistema inteiro enquanto a sessão durava — o WGC precisa compor tudo do
monitor (cursor incluso) numa única textura, o que desliga overlay de
hardware daquele monitor durante a captura. Não aparecia como uso alto de
CPU/GPU (é troca de modo de composição, não computação) e não dependia de
qualidade/fps.

Corrigido trocando pra **DXGI Desktop Duplication** (`IDXGIOutputDuplication`,
Windows 8+) só para captura de tela inteira — a API padrão de apps de
transmissão para isso. Sem indicador visual, sem a troca de composição que travava o cursor,
e o cursor nem aparece na captura por padrão (Desktop Duplication não inclui
o ponteiro na textura, ao contrário do WGC). Ver
`Capture/Interop/Direct3D11Interop.cs::CreateDesktopDuplication` e
`Capture/WgcWindowVideoCaptureEngine.cs::DuplicationLoop`.

A captura de **janela** continua no WGC (`StartWindowCapture`): é o que
isola a janela, sem vazar outra que esteja por cima. O contorno amarelo é
desligado antes de `StartCapture` com `IsBorderRequired = false`
(`GraphicsCaptureItemInterop.TryDisableCaptureBorder`, pela interface
`IGraphicsCaptureSession3`, acessada pelo vtable desde quando o TFM era o 19041).
Funciona no Windows 11 sem pedir permissão ao usuário (app não empacotado);
no Windows 10 a interface não existe e a borda continua.

O TFM é `net8.0-windows10.0.26100.0` (projeção WinRT do Windows 11 24H2) com
`SupportedOSPlatformVersion` 10.0.19041.0: o Windows mínimo não mudou. No 24H2
ou mais novo, conferido em runtime (`ApiInformation.IsPropertyPresent`), a
sessão do WGC recebe `MinUpdateInterval` igual ao intervalo do fps alvo (o DWM
deixa de compor quadros que o `FramePacer` descartaria) e
`DirtyRegionMode = ReportOnly`: quadro sem região suja é conteúdo igual e não é
publicado (`Capture/WgcDirtyRegionGate.cs`). Quem entra na transmissão com a
janela parada não fica sem imagem porque a página já reenvia o último quadro a
cada 250 ms com a fonte parada (`IDLE_REPEAT_MS`); e uma mudança que o pacer
recusou sai no quadro seguinte mesmo "limpo". Sem a API, nada muda.

Se o WGC recusar a janela (`CreateForWindow` falha) ou não existir no Windows,
a janela é capturada por `PrintWindow(PW_RENDERFULLCONTENT)` num DIB BGRA, no
ritmo do `FramePacer` com timer de alta resolução, recortada à área visível
(`DWMWA_EXTENDED_FRAME_BOUNDS`) e publicada pelo mesmo `FrameCaptured`.
Conteúdo protegido sai preto e cai na mesma detecção de quadro em branco.

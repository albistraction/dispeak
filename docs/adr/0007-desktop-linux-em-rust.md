# 0007 — Dispeak Desktop para Linux em Rust

- Status: aceita (aprovada pelo dono em 2026-11-17); F1 escrita, ainda não compilada nem testada num Linux
- Data: 2026-11-17
- Regras afetadas: DSK-01 (escopo passa a incluir `desktop-linux/`), ARQ-01 (sem mudança: nada vai ao backend), ADR 0004 (E2EE no SFU: condiciona a escolha do motor)

## Contexto

O dono quer o app desktop também no Linux (Ubuntu e Nobara), escrito em Rust.
O cliente atual (`desktop/Concord.Desktop/`, ~10 mil linhas de C#) é WPF +
WebView2 e só roda no Windows. A maior parte dele é captura nativa (WGC, DXGI,
WASAPI por processo) e codificação por hardware (ADR 0005), toda presa a APIs
do Windows.

Restrições que decidem o desenho:

1. **O motor da página precisa ser Chromium.** A chamada usa WebRTC com
   transformação de quadros codificados (`frontend/app/room-client/e2ee.ts`,
   `frontend/app/cloudflare-sfu.ts`) para cifrar a mídia que passa pelo SFU
   (ADR 0004). O webview do sistema no Linux (WebKitGTK, usado por Tauri e
   wry) não tem esse suporte de forma confiável e, em muitas distribuições,
   nem WebRTC. Sem ele a tela e a webcam pelo SFU teriam de sair em claro,
   o que é proibido.
2. **Wayland é o padrão** no Ubuntu (GNOME) e no Nobara (KDE). Captura de tela
   só passa pelo portal (`xdg-desktop-portal` + PipeWire), com o seletor do
   sistema; não existe "capturar a janela X em silêncio" como no WGC.
3. Ubuntu (deb/snap) e Nobara (Fedora, rpm/flatpak) empacotam diferente.

## Alternativas

1. **Não mudar** — Linux continua só pelo navegador. Funciona (o Chromium
   compartilha tela pelo portal), mas sem app, sem ícone, sem instância única,
   e com os links e permissões do navegador comum.
2. **Tauri/wry (webview do sistema)** — Rust puro e leve, mas no Linux é
   WebKitGTK: quebra a E2EE do SFU (restrição 1). Descartada.
3. **Rust + CEF embutido (crate `cef`)** — janela própria com Chromium
   dentro do processo. Resolve a restrição 1, mas o build exige baixar a
   distribuição do CEF (~300 MB) e compilar o wrapper C++ com CMake, o
   binário final passa de 200 MB, e cada atualização de segurança do Chromium
   exige rebuild e nova release nossa.
4. **Rust controlando um Chromium por DevTools Protocol num pipe** — o
   processo Rust abre um Chromium (o empacotado no AppImage, ou o Chrome /
   Chromium instalado) em modo app, com perfil próprio, e o comanda pelo
   `--remote-debugging-pipe` (descritores 3 e 4, sem porta TCP aberta).
   Resolve a restrição 1, o crate é Rust puro (sem C++ no build, compila e
   testa em qualquer máquina), e o Chromium do sistema recebe as atualizações
   de segurança da distribuição. Custa depender de um Chromium presente (ou
   empacotado) e não ter controle fino da moldura da janela.

## Decisão

Opção 4, em fases. O WPF do Windows **não muda** nesta decisão: a migração do
Windows para o mesmo código Rust fica para depois, só se manter dois clientes
pesar.

- **F1 (este commit)** — casca: abre o frontend da origem confiável
  (`CONCORD_WEB_URL`, mesmo padrão do Windows) numa janela de app, perfil em
  `$XDG_DATA_HOME/dispeak`, instância única por socket Unix, navegação do
  frame principal presa à origem confiável (o resto abre no navegador padrão
  via `xdg-open`, só `http`/`https`), janelas novas `about:blank` aceitas
  (popout da transmissão) e as demais reabertas fora, microfone e câmera
  concedidos só à origem confiável. Wayland nativo e encoder/decoder VA-API
  ligados por flag. **Sem ponte nativa** (`window.chrome.webview` não existe):
  a página se comporta como a web, e o compartilhamento de tela usa o
  `getDisplayMedia` do Chromium, que no Wayland já passa pelo portal. Expor a
  ponte agora faria o diálogo de transmissão mostrar "Capturar jogo" sem
  captura nativa por trás.
- **F2** — áudio de um app só: o Rust cria no PipeWire uma fonte virtual
  ligada apenas aos fluxos do app escolhido e a página a abre por
  `getUserMedia` como se fosse um microfone. Não há quadro passando pela
  ponte; o áudio continua só no navegador e na malha P2P/SFU. Junto vem a
  ponte (com o mesmo protocolo e validação do Windows) e a mudança no
  frontend para respeitar `windowCaptureSupported: false`.
- **F3** — bandeja (StatusNotifierItem), AppImage com Chromium empacotado e
  atualização. Flatpak se o AppImage não bastar no Nobara.

## Consequências

- Distribuição na F1: o workflow `desktop-release.yml` compila um binário
  estático (musl) depois da publicação do Windows e o anexa à mesma release
  como `.tar.gz` com `install.sh`; o CI testa o crate em todo PR.
- Código novo em `desktop-linux/` (crate `dispeak-linux`). Dependências:
  `serde`, `serde_json`, `url`, `libc`. Sem C/C++ no build.
- Privacidade: nada muda. O app não fala com o backend por conta própria, não
  vê mídia e não abre porta de rede (o DevTools vai por pipe herdado só pelo
  Chromium filho).
- Desempenho: a codificação fica no Chromium (VA-API/NVENC pela flag), sem
  cópia extra nossa. Nada de reduzir resolução, fps ou bitrate.
- DSK-01 passa a citar `desktop-linux/`. Diagramas de containers ganham o
  cliente Linux.
- Reverter: apagar `desktop-linux/` e esta linha da tabela de ADRs; nada no
  frontend ou no backend depende dele.

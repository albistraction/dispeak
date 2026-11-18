# Dispeak Desktop para Linux

Casca em Rust em volta do mesmo frontend web, para Ubuntu, Nobara e outras
distribuições. Decisão e fases: [ADR 0007](../docs/adr/0007-desktop-linux-em-rust.md).
O cliente Windows continua em [`desktop/`](../desktop/README.md).

## Como funciona

O executável `dispeak` abre um Chromium em modo app (janela sem abas), com
perfil próprio em `~/.local/share/dispeak/chromium-profile`, e o controla pelo
DevTools Protocol num pipe herdado (`--remote-debugging-pipe`, sem porta de
rede). Pelo DevTools ele:

- prende o frame principal à origem confiável (`CONCORD_WEB_URL`); links para
  fora abrem no navegador padrão (`xdg-open`, só `http`/`https`);
- deixa abrir só janelas `about:blank` (o popout da transmissão) e manda o
  resto para o navegador padrão;
- concede microfone e câmera só à origem confiável;
- traz a janela à frente quando o app é aberto de novo (instância única).

Precisa ser Chromium porque a criptografia da tela e da webcam no SFU
(ADR 0004) depende de um recurso de WebRTC que o WebKitGTK não tem.

Compartilhar a tela usa o seletor do sistema (portal do Wayland), como no
Chrome. Ainda não há captura de áudio de um app só, bandeja nem atualização
automática (fases F2 e F3 do ADR).

## Requisitos

- Google Chrome (deb/rpm do site do Google) ou Chromium de pacote nativo.
  O Chromium em snap ou flatpak não foi testado: o pipe do DevTools depende
  de herdar descritores e o confinamento pode bloquear. Para escolher à mão:
  `DISPEAK_CHROMIUM=/caminho/do/chrome`.
- Para codificação por hardware: driver VA-API (`intel-media-driver`,
  `mesa-va-drivers`; NVIDIA via `nvidia-vaapi-driver`).
- Para compilar: Rust 1.75+ (`rustup`). Não precisa de C/C++.

## Compilar, testar, rodar

```bash
cd desktop-linux
cargo test                 # regras puras (rodam em qualquer sistema)
cargo build --release      # gera target/release/dispeak
./target/release/dispeak
```

Variáveis:

| Variável | Para quê |
|---|---|
| `CONCORD_WEB_URL` | outra origem (padrão: produção). Só `https`, ou `http` em localhost |
| `DISPEAK_CHROMIUM` | executável do Chromium a usar |

## Instalar

Cada versão do desktop publicada pelo workflow `desktop-release.yml` traz
`Dispeak-linux-x86_64-<versão>.tar.gz` (binário estático musl, roda em
qualquer distribuição) e o `.sha256` dele, anexados à mesma release do
Windows em `albistraction/dispeak-releases`.

```bash
tar xzf Dispeak-linux-x86_64-*.tar.gz
cd Dispeak-linux-x86_64-*/
./install.sh            # ~/.local/bin, menu de aplicativos e ícone, sem sudo
./install.sh --remove   # desinstala
```

Ainda não há atualização automática no Linux (F3): baixe a versão nova e rode
o `install.sh` de novo. O CI (`ci.yml`, job `desktop-linux`) roda
`cargo test` e `cargo build` em todo PR.

## Mapa do código

| Arquivo | O quê |
|---|---|
| `src/main.rs` | ciclo de vida: instância única, abre o Chromium, laço de eventos |
| `src/config.rs` | variáveis de ambiente e pastas XDG |
| `src/policy.rs` | origem confiável e decisões de navegação/janela (puro) |
| `src/session.rs` | regras da janela sobre os eventos do DevTools (puro, testado sem navegador) |
| `src/cdp.rs` | enquadramento das mensagens do DevTools no pipe |
| `src/browser.rs` | escolha do Chromium e linha de comando |
| `src/launcher.rs` | `fork`/`exec` com o pipe nos descritores 3 e 4; `xdg-open` |
| `src/single_instance.rs` | `flock` + socket Unix em `$XDG_RUNTIME_DIR/dispeak` |

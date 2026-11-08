# Concord Chat

Sala privada para assistir junto com amigos. A aplicação tem frontend React/Vinext, API ASP.NET Core e PostgreSQL. Voz e webcam usam WebRTC P2P em malha; a transmissão de tela usa Cloudflare Realtime SFU quando configurado, com fallback P2P. O backend mantém contas, salas e chat e só autentica/sinaliza a mídia — os bytes nunca passam pelo Railway.

## Funcionalidades

- captura de tela em até 1920×1080, 30 fps e áudio opcional da aba, otimizada para movimento e com bitrate adaptado por participante;
- player sincronizado por URL direta: cada navegador carrega a mídia da origem e o Concord mantém todos no mesmo ponto, sem upload de arquivo;
- catálogo privado FilmesJr integrado ao mesmo player: busca filmes/séries e escolhe episódios dentro do Concord, enquanto login e Bearer ficam somente no backend;
- Watch Together do YouTube: player oficial embutido (IFrame Player API) sincronizado do mesmo jeito, com busca de vídeos por dentro do Concord (opcional, exige `YOUTUBE_API_KEY`) além de colar o link direto;
- chamada de voz P2P para vários participantes e votação para pausar;
- cronômetro da chamada ao lado de cada sala de voz ocupada (e da ligação privada), igual para todos: conta desde que a sala ficou ocupada e só zera quando ela esvazia;
- soundboard integrado ao MyInstants (busca e "em alta", em botões redondos coloridos): qualquer participante toca um som durante a chamada e todos ouvem — o clique vira um aviso pela malha P2P e cada um toca o MP3 localmente, com volume próprio e opção de silenciar os efeitos só para si; quem está tocando ganha um anel azul na grade e na sidebar. Os bytes do MP3 passam pelo proxy de mídia já existente do backend, nunca direto do domínio de terceiro;
- grade da chamada como a do Discord: quadradinhos 16:9 de mesmo tamanho para cada pessoa na voz (avatar, mudo e anel de quem fala) e para cada tela, webcam e sessão sincronizada, redimensionados para ocupar o painel (quem não cabe vira um "+K"); modo Foco com um em destaque — clicar fixa, clicar de novo solta — e a fileira de membros embaixo, com altura ajustável e opção de esconder; nas configurações de Voz e vídeo, "Priorizar quem está falando" e "Mostrar participantes sem vídeo";
- barra de chamada em tela cheia: com a voz conectada, o player em tela cheia ganha no rodapé os mesmos controles do painel do usuário (microfone e fone com menus de dispositivo, webcam, tela, sessão sincronizada, soundboard e desconectar), que somem com o mouse parado;
- microfone processado inteiro no próprio navegador (nenhum áudio passa pelo servidor): modo de processamento Voz (padrão), Estúdio (sem processamento nenhum, para música) ou Personalizado (você escolhe cancelamento de eco e ganho automático); supressor de ruído escolhível — Desligado, Padrão do navegador, Gate, Speex, RNNoise ou GTCRN (padrão), só os que o navegador consegue rodar, um por vez, com WebAssembly em AudioWorklet servido pela própria origem; trocar de supressor é ao vivo, com crossfade de 20 ms e sem cortar a voz, e um supressor que falha cai sozinho para o filtro do navegador; depois do supressor, um gate de detecção de voz próprio (piso de ruído medido, lookahead de 10 ms, hold de 180 ms) com sensibilidade automática ou manual, com medidor ao vivo nas configurações; sem compressor nem nivelador no caminho; Opus em banda cheia a 64 kbps com FEC, prioridade alta e redundância RED (Chrome/Edge) contra voz picotada com perda de pacote; a cadeia é medida por uma bancada reprodutível (`npm run voice-bench`);
- anel de quem está falando calculado no seu próprio navegador a partir do áudio (o seu, depois do gate — acende exatamente quando sua voz está indo para a chamada — e o de cada pessoa que chega), com histerese para não piscar, e reforço automático do volume de quem fala baixo (sem passar do volume que você escolheu para a pessoa);
- teste de microfone com opção de ouvir a própria voz já processada (aviso para usar fones e evitar eco), trocando de supressor em tempo real para comparar;
- sinalização instantânea por WebSocket, sem gravar SDP ou ICE no PostgreSQL;
- servidores STUN públicos do Google e fallbacks configuráveis para descoberta de endereços;
- recuperação automática do WebSocket e reinício de ICE quando a rota P2P muda;
- exclusividade de chamada entre plataformas: conectar numa chamada de voz pelo app desktop enquanto a mesma conta já está em outra pelo navegador (ou vice-versa) encerra a sessão mais antiga com um aviso — igual ao "você está em uma chamada em outro lugar" do Discord. Várias abas do mesmo navegador continuam coexistindo normalmente;
- servidores e salas de texto ou voz criados pelos próprios usuários; criar servidor já define nome, ícone, banner, cor e descrição de uma vez, com prévia ao vivo (só o nome é obrigatório);
- escolha da saída de áudio (alto-falante ou fone) no menu rápido do fone e nas configurações de voz, como a do microfone: vale para vozes, transmissões, sessão sincronizada, soundboard, teste do microfone e sons do Concord, volta sozinha para a saída padrão se o dispositivo for desconectado (navegadores sem `setSinkId` mostram que não dá para escolher);
- "Assistir" uma transmissão abre o player na hora em "Conectando à transmissão…" e abre sozinho quando a mídia chega, com nova tentativa automática e erro claro com "Tentar de novo" se ela nunca chegar;
- avisos num padrão único: cartão no topo com ícone por tipo (informação, carregando, sucesso, aviso, erro), fechar e ação opcional, nos temas claro e escuro;
- painel de depuração da transmissão só para administradores (taxa, quadros por segundo, resolução, codec, limitação de qualidade e RTT para quem transmite; perdas, jitter, quadros descartados e congelamentos para quem assiste), atualizado a cada segundo;
- quem transmite é avisado do gargalo da transmissão com uma frase do que fazer (captura do jogo lenta, computador sem dar conta de codificar ou internet sem dar conta), com uma bolinha âmbar no botão da transmissão enquanto durar; se a captura não entrega os 60 fps pedidos por 5 s, a transmissão passa sozinha para 30 fps (uma vez, sem voltar sozinha);
- popover "Conexão de voz" com o ping de cada pessoa da chamada (perda, jitter e rota: direta, via NAT ou via relay TURN, pior primeiro), o ping separado em voz (P2P), transmissão (SFU) e servidor, e uma frase dizendo se o ping alto é com uma pessoa só ou com todo mundo (aí o problema é a sua conexão); quem transmite vê o envio, a limitação do encoder, o upload estimado e um aviso quando a transmissão parece saturar o upload;
- botão "Testar conexão" no mesmo popover (uns 10 s): ping ao servidor e ao SFU, upload medido por um envio de teste ao SFU da Cloudflare (nunca ao backend), quanto o ping sobe com o upload cheio, rota da voz e uma recomendação simples ("Seu upload aguenta transmitir em 1080p a 60 fps", "Use 720p a 30 fps", "Você está via relay");
- a voz tem prioridade sobre a transmissão de tela: se o ping da voz (ou do envio ao SFU) sobe e fica alto, ou o envio perde pacote, o teto de bitrate da tela baixa em degraus e volta devagar quando estabiliza; pelo SFU, o upload estimado pelo WebRTC também limita a tela com folga para a voz, e quem transmite é avisado uma vez se o upload não comporta a qualidade escolhida (só o bitrate muda, nunca resolução nem fps);
- quem assiste vê um indicador de carregando quando a imagem da transmissão para de chegar e, depois de alguns segundos, "A transmissão travou — aguardando imagem de {nome}", que some no quadro seguinte;
- ninguém sai da chamada em silêncio: o painel do usuário só diz "Voz conectada" quando a voz está conectada e o servidor confirmou a presença; senão mostra "Reconectando…", "Conexão instável" ou "Sem conexão — tentando de novo" e continua tentando sozinho, sem limite; quem transmite vê um selo da transmissão (Ao vivo, Recuperando, Ao vivo · P2P, Falhou), e a transmissão que cai no servidor de transmissão é republicada sozinha (indo direto por P2P enquanto ele não volta) ou, se não voltar, para com um aviso em vez de seguir "ao vivo" sem ninguém ver;
- tela de Amigos em largura cheia com abas (Disponível, Todos, Pendente, Adicionar amigo), busca, lista completa com avatar/status/mensagem/remover amizade e coluna "Ativo agora" (sala de voz ou ligação privada);
- tela de Amigos no estilo Discord (2026-10-30): abas Disponível, Todos, Pendente e Bloqueado na barra do topo, "Adicionar amigo" em um passo (digita o @nome e o pedido já sai), linhas com mensagem e menu (iniciar chamada de voz, remover amizade) e a coluna "Ativo agora" com botão para entrar na sala de voz do amigo;
- cargos de servidor (tags de membro): o dono ou um administrador cria cargos com nome, cor e "mostrar separadamente na lista de membros", reordena arrastando e atribui pelo cartão de perfil; o nome do membro ganha a cor do cargo mais alto na lista de membros e no chat, e a lista agrupa por cargo, Disponível e Offline;
- tela da chamada no estilo Discord: palco escuro com cabeçalho sobreposto (convidar, membros, chat como painel lateral), quadradinhos na cor de cada pessoa com "⋯" para o volume individual, dica "Convide amigos" quando se está sozinho, barra de controles que some após 3 s parado quando há transmissão e tela cheia da chamada inteira;
- botão de sair ao lado do botão de tema em todos os cabeçalhos;
- lista de amigos aceitos abre conversa privada com um clique, no modal de amigos e no seletor de chats privados;
- convite de servidor restrito a amigos: escolher "Convidar" na lista de amigos gera o link e já o envia como mensagem na conversa privada;
- convite por link mostra uma prévia do servidor (nome, ícone e quantidade de membros) antes de confirmar a entrada, em vez de entrar automaticamente;
- configurações pessoais em camada própria, com barra lateral pesquisável (Perfil, Conta e segurança, Voz e vídeo, Aparência), e editor de perfil com prévia ao vivo do card que os outros veem (avatar, banner, cor, nome e “Sobre você” editáveis direto na prévia); alterações de perfil só valem ao clicar em “Salvar alterações” na barra de alterações não salvas, que treme se você tentar fechar sem salvar ou redefinir;
- histórico persistente e independente em cada sala;
- medidor de atividade do microfone, silenciar e reativar;
- compartilhar tela em dois passos — no app desktop, escolher o aplicativo ou a tela numa grade de miniaturas e depois ajustar resolução e quadros antes de entrar ao vivo; no navegador, perfil (nitidez ou jogo) e FPS antes do seletor nativo — e botão para encerrar a transmissão;
- login próprio do Concord; a senha da Paramount+ continua somente no site oficial;
- primeira conta criada vira administradora automaticamente;
- novos cadastros ficam pendentes até o administrador aprovar pelo painel ou pelo link recebido por e-mail;
- senhas com PBKDF2-SHA256 e sessões em cookie `HttpOnly`;
- banco PostgreSQL e containers separados para frontend e backend;
- Concord Desktop (Windows, opcional): mesma interface do Railway dentro de um WebView2, com janela isolada por Windows Graphics Capture, tela inteira por DXGI e áudio WASAPI (janela por processo; tela excluindo o próprio Concord). O início/fim nativo é confirmado antes de anunciar “AO VIVO” — ver [`desktop/README.md`](desktop/README.md).
- botão "Reportar um bug" no cabeçalho (ícone de inseto, ao lado das notificações): formulário curto (título + descrição) que chega por e-mail ao administrador com o relato e a identidade de quem está logado; ao fechar o modal, uma pequena animação ("a corrida até o portal") comemora o envio.

## Rodar com Docker

```bash
docker compose up --build
```

Abra `http://localhost:3000`. No ambiente local o envio de e-mail fica desativado se `RESEND_API_KEY` não estiver configurado; o administrador ainda pode aprovar pelo painel.

No WSL, entre na pasta montada antes de iniciar:

```bash
cd /caminho/onde/voce/clonou/concord-chat
docker compose up --build
```

Para ativar os e-mails no Compose, exporte `RESEND_API_KEY` e `EMAIL_FROM` no mesmo terminal antes de subir os serviços.

## Rodar sem Docker

Requer Node.js 22.13+, .NET 10 e PostgreSQL.

```bash
npm run setup   # instala as dependências do frontend (frontend/)
npm run dev
```

Em outro terminal, configure as variáveis de `backend/.env.example` no ambiente e execute:

```bash
dotnet run --project backend
```

## Deploy no Railway

Crie um projeto no Railway com um banco PostgreSQL e dois serviços ligados ao mesmo repositório.

### Serviço backend

1. Defina o **Root Directory** como `/backend`.
2. O Railway usará `backend/railway.toml` e `backend/Dockerfile`.
3. Adicione as variáveis:
   - `DATABASE_URL`: referência à variável `DATABASE_URL` do serviço PostgreSQL;
   - `FRONTEND_URL`: domínio público HTTPS do frontend, sem barra final;
   - `PUBLIC_API_URL`: domínio público HTTPS deste backend, sem barra final;
   - `RESEND_API_KEY`: chave da API Resend;
   - `EMAIL_FROM`: remetente verificado, por exemplo `Concord <contas@seudominio.com>`;
   - `BUG_REPORT_EMAIL`: caixa de entrada que recebe o e-mail do botão "Reportar bug". Reaproveita `RESEND_API_KEY`/`EMAIL_FROM`; sem ela, o report fica indisponível (503) sem derrubar o backend;
   - `CLOUDFLARE_TURN_KEY_ID`: ID da chave TURN criada no Cloudflare Realtime;
   - `CLOUDFLARE_TURN_API_TOKEN`: token secreto associado à chave TURN;
   - `CLOUDFLARE_TURN_TTL_SECONDS`: opcional, `3600` por padrão (mínimo 300, máximo 172800).
   - `ICE_STUN_URLS` (opcional): servidores STUN entregues ao navegador junto com o TURN, separados por vírgula. Só `stun:`/`stuns:` são aceitos; entradas inválidas são ignoradas com aviso no log. Padrão: `stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302`.
   - `CLOUDFLARE_SFU_APP_ID`: App ID criado em Cloudflare Realtime;
   - `CLOUDFLARE_SFU_APP_SECRET`: App Secret correspondente, somente no backend. Sem o par, tela volta automaticamente ao P2P.
   - `CLOUDFLARE_R2_ACCOUNT_ID`: ID da conta Cloudflare;
   - `CLOUDFLARE_R2_ACCESS_KEY_ID`: Access Key ID de um token R2 limitado ao bucket;
   - `CLOUDFLARE_R2_SECRET_ACCESS_KEY`: segredo do token R2;
   - `CLOUDFLARE_R2_BUCKET`: nome do bucket, por exemplo `concord-media`;
   - `CLOUDFLARE_R2_PUBLIC_URL`: domínio público HTTPS do bucket, sem barra final (`r2.dev` ou domínio próprio).
   - `GIPHY_API_KEY`: chave da API Giphy usada somente pelo backend para pesquisar GIFs.
   - `YOUTUBE_API_KEY`: chave da YouTube Data API v3, usada somente pelo backend para pesquisar vídeos no Watch Together. Sem ela, a busca degrada graciosamente (mensagem de indisponível); colar o link direto do vídeo continua funcionando normalmente.
   - `FILMESJR_API_URL`: URL base HTTPS da sua API FilmesJr (inclua o prefixo da API, se houver).
   - `FILMESJR_EMAIL`: e-mail da sua conta paga na API FilmesJr, somente no backend.
   - `FILMESJR_PASSWORD`: senha da sua conta paga na API FilmesJr, somente no backend.
   - `REDIS_URL` (opcional): necessária ao rodar **mais de uma réplica** do backend atrás do mesmo domínio (ex.: escalar o serviço no Railway). Aceita a URI fornecida pelo provedor (`redis://`/`rediss://`) ou o formato nativo do StackExchange.Redis. Sem ela, o backplane fica em memória e é adequado a uma réplica. Com ela, Redis/Valkey guarda somente relay, roster, tickets, leases/retomada e estado sincronizado efêmero — nunca mídia (ver `.claude/docs/arquitetura.md`).
   - `REDIS_REQUIRED` (opcional, `false` por padrão): defina como `true` junto de `REDIS_URL` em produção multi-réplica para que `/health/ready` fique `degraded` (em vez de fingir saudável) quando o Redis estiver fora do ar.
4. Gere um domínio público. A verificação de saúde usa `/health`.

### Serviço frontend

1. Deixe o **Root Directory** como `/`.
2. O Railway usará `railway.toml` e `frontend/Dockerfile` automaticamente.
3. Crie `API_URL` como variável de **runtime** do serviço frontend, com o domínio público HTTPS do backend. Sugestão: `https://${{backend.RAILWAY_PUBLIC_DOMAIN}}` (troque `backend` pelo nome do seu serviço backend), assim o valor acompanha o domínio do backend sem edição manual.
4. Crie `MEDIA_CDN_URL` como variável de runtime com o mesmo valor de `CLOUDFLARE_R2_PUBLIC_URL`. É apenas o endereço público do CDN, nunca uma chave.
5. Gere o domínio e faça o deploy.

`API_URL` e `MEDIA_CDN_URL` **não** entram no bundle: o servidor do frontend as lê a cada requisição, entrega ao navegador numa `<meta name="concord-config">` e monta a partir de `API_URL` a origem `wss:` da CSP (ver `frontend/app/runtime-config.ts` e `frontend/worker/index.ts`). Mudou o domínio da API? Basta atualizar a variável e reiniciar o serviço, sem rebuild. Transição: um serviço antigo que ainda só tem `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_MEDIA_CDN_URL` continua funcionando, porque elas são usadas como fallback em runtime; renomeie-as para `API_URL`/`MEDIA_CDN_URL` quando puder. Como a sessão usa cookie entre dois domínios Railway, ambos precisam estar em HTTPS e `FRONTEND_URL` deve coincidir exatamente com a origem do navegador.

As variáveis `CLOUDFLARE_TURN_*` pertencem **somente ao backend**. Nunca use o prefixo `NEXT_PUBLIC_` nelas. O backend troca o token secreto por usuário e senha TURN temporários; apenas essas credenciais curtas chegam ao navegador, pois o próprio WebRTC precisa delas para autenticar no relay. Elas são renovadas antes de expirar sem interromper a sala.

As variáveis `CLOUDFLARE_SFU_*` também pertencem **somente ao backend**. O frontend negocia SDP por rotas autenticadas do Concord; o App Secret nunca entra no bundle. Com SFU, quem transmite envia uma única cópia de tela/áudio ao PoP da Cloudflare, independentemente do número de espectadores. Voz e webcam continuam P2P nesta etapa.

As variáveis `CLOUDFLARE_R2_ACCESS_KEY_ID` e `CLOUDFLARE_R2_SECRET_ACCESS_KEY` também pertencem **somente ao backend**. O frontend envia o arquivo autenticado ao backend, que valida os bytes e grava no R2. O PostgreSQL guarda a URL permanente junto da mensagem ou figurinha; o arquivo continua no bucket após restart e novo deploy. `MEDIA_CDN_URL` não é segredo: serve apenas para o navegador reconhecer e carregar diretamente os objetos do domínio público do bucket.

As variáveis `FILMESJR_*` pertencem **somente ao backend**. O backend entra na API com sua conta, mantém o Bearer em memória e devolve ao navegador apenas dados normalizados do catálogo e a URL de reprodução escolhida. Não crie versões `NEXT_PUBLIC_` dessas variáveis. Como o player é direto, essa URL é enviada aos participantes da sessão; ela precisa ser uma URL pública ou assinada que funcione no elemento `<video>` sem cabeçalho Bearer.

`REDIS_URL`/`REDIS_REQUIRED` pertencem **somente ao backend** e nunca têm versão `NEXT_PUBLIC_`. Redis/Valkey aqui é só o plano de controle entre réplicas (relay de offer/answer/ICE, roster/presença de voz, tickets e leases de retomada, snapshot sincronizado) — áudio, vídeo, webcam e tela **nunca** passam por ele nem pelo Railway. Rodando uma única réplica (o padrão), não defina `REDIS_URL`: o backend usa um backplane em memória com o mesmo contrato, sem custo nem dependência externa.

### Preparar o armazenamento de imagens no Cloudflare R2

1. Em **Storage & databases → R2**, crie um bucket Standard chamado `concord-media`.
2. Em **Manage R2 API Tokens**, crie um token com **Object Read & Write** limitado somente a esse bucket e copie o Access Key ID e Secret Access Key para o backend no Railway.
3. No bucket, habilite acesso público por um domínio próprio ou pelo endereço de desenvolvimento `r2.dev` e use esse endereço em `CLOUDFLARE_R2_PUBLIC_URL`.
4. Use o mesmo endereço em `MEDIA_CDN_URL` no serviço frontend (variável de runtime) e reinicie os dois serviços.

Uploads aceitos: PNG, JPEG, GIF, WebP e AVIF de até 8 MB. O backend confere a assinatura real do arquivo, não apenas a extensão enviada pelo navegador. Endereços HTTPS colados no chat ou na criação de figurinhas também são baixados pelo backend e copiados para o R2 antes de o registro ser salvo, evitando depender do servidor de origem.

## Como entram os amigos

1. A primeira pessoa a usar **Solicitar cadastro** vira administradora e já entra.
2. As demais enviam nome, e-mail e senha e recebem o estado pendente.
3. O administrador recebe um link por e-mail ou abre a faixa **Administração** no topo da sala.
4. Depois da aprovação, o amigo entra normalmente, abre o link copiado da sala e clica na sala de voz.

## Concord Desktop (Windows)

Cliente nativo opcional em `desktop/` (C#/.NET 8, WPF, WebView2 e Velopack, totalmente self-contained — sem dependência de runtime externo) — documentação completa em [`desktop/README.md`](desktop/README.md) e [`docs/agent-index/desktop.md`](docs/agent-index/desktop.md). Resumo:

- carrega a mesma interface publicada no Railway (`CONCORD_WEB_URL`) dentro de um `WebView2`, sem duplicar nem mover o frontend;
- adiciona captura de jogo nativa: áudio isolado por processo (WASAPI `PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE`) e vídeo de uma janela (Windows Graphics Capture), sem depender do seletor `getDisplayMedia` do navegador;
- os dois viram faixas WebRTC reais (`MediaStreamTrack`) via um ring buffer de memória compartilhada (`CoreWebView2SharedBuffer`) e um `AudioWorklet`/`MediaStreamTrackGenerator` no lado JS — nunca base64 nem JSON grande;
- **atualização da interface**: automática, porque o WebView2 sempre carrega a URL do Railway; o app só decide o momento de recarregar (o frontend, que sabe se você está em chamada, decide sozinho);
- **atualização do executável**: via Velopack, a partir de um manifesto (`/api/desktop/manifest`) que o backend expõe — o binário fica no GitHub Releases/R2, nunca no Railway.

Publicar uma atualização **web** (frontend): é o deploy normal do Railway — nada além disso, o desktop recarrega sozinho.

Publicar uma atualização **nativa** (executável): `dotnet publish` + `vpk pack` (assinado) + `vpk upload github` para um repositório de releases dedicado. No backend do Railway basta uma variável, configurada uma vez: `DESKTOP_FEED_URL` (ex.: `https://github.com/<dono>/<repo>/releases/latest/download/`) — versão e hash saem do próprio feed. Passo a passo completo (certificado de assinatura, criação do repositório de releases, comandos) em [`desktop/README.md`](desktop/README.md).

## Limites importantes

- DRM da Paramount+ pode gerar tela preta ou remover o áudio capturado. O projeto não contorna DRM.
- O modal do Concord configura qualidade e áudio, mas navegadores sempre exigem seu próprio seletor protegido para escolher a tela, janela ou aba.
- O player sincronizado aceita URLs diretas de mídia compatíveis com o elemento de vídeo do navegador, como MP4 e WebM, ou um link/vídeo do YouTube (player oficial embutido). Outros serviços de streaming como a Paramount+ devem ser usados pela transmissão de tela; o Concord não contorna DRM nem controla players externos.
- WebRTC criptografa o tráfego. Na voz/webcam P2P, participantes ainda podem descobrir o IP entre si; a tela via SFU deixa de expor o IP do transmissor diretamente aos espectadores. “P2P” não significa anonimato.
- O STUN vem do backend (`ICE_STUN_URLS`) junto com o TURN; por padrão, o da Cloudflare fica em primeiro lugar e há somente um STUN do Google como fallback. O navegador só usa sua cópia local desses dois até a primeira resposta do backend. Quando a conexão direta é bloqueada por NAT simétrico, CGNAT ou firewall, o WebRTC tenta no máximo duas rotas TURN temporárias da Cloudflare: UDP e TLS/TCP. Sem o ID e o token `CLOUDFLARE_TURN_*`, o sistema volta ao comportamento STUN/P2P anterior.
- A sala usa topologia mesh: cada participante envia mídia diretamente a todos os demais. Funciona bem para grupos pequenos, mas o consumo de upload cresce a cada pessoa adicionada. Para conter isso, a transmissão de tela respeita um orçamento de upload de 6 Mbps dividido entre os participantes: entrar mais gente reduz a qualidade de cada fluxo em vez de saturar a conexão de quem transmite.
- Microfone e compartilhamento de tela exigem HTTPS fora de `localhost`.
- Concord Desktop: áudio por árvore de processo exige Windows 10 build 20348+; em versões anteriores a transmissão continua em vídeo. Jogos com tela cheia exclusiva, anti-cheat ou DRM que peçam exclusão de captura ao Windows não podem ser capturados (o app detecta e avisa, não tenta contornar). Vídeo respeita a qualidade/fps escolhidos e o mesmo orçamento de upload usado no navegador.

# Concord Chat

Sala privada para assistir a uma aba da Paramount+ com amigos. A aplicação tem frontend React/Vinext, API ASP.NET Core e PostgreSQL. Tela e chamada de voz trafegam diretamente entre os navegadores por WebRTC P2P em malha. O backend mantém contas, salas e chat e usa WebSocket apenas para sinalizar as conexões WebRTC.

## Funcionalidades

- captura de tela em até 1920×1080, 30 fps e áudio opcional da aba, otimizada para movimento e com bitrate adaptado por participante;
- player sincronizado por URL direta: cada navegador carrega a mídia da origem e o Concord mantém todos no mesmo ponto, sem upload de arquivo;
- chamada de voz P2P para vários participantes e votação para pausar;
- supressão local de ruído com RNNoise em WebAssembly, compressor de voz e fallback para o filtro nativo do navegador;
- sinalização instantânea por WebSocket, sem gravar SDP ou ICE no PostgreSQL;
- servidores STUN públicos do Google e fallbacks configuráveis para descoberta de endereços;
- recuperação automática do WebSocket e reinício de ICE quando a rota P2P muda;
- servidores e salas de texto ou voz criados pelos próprios usuários;
- histórico persistente e independente em cada sala;
- medidor de atividade do microfone, silenciar e reativar;
- modal de configuração da transmissão e botão para encerrá-la;
- login próprio do Concord; a senha da Paramount+ continua somente no site oficial;
- primeira conta criada vira administradora automaticamente;
- novos cadastros ficam pendentes até o administrador aprovar pelo painel ou pelo link recebido por e-mail;
- senhas com PBKDF2-SHA256 e sessões em cookie `HttpOnly`;
- banco PostgreSQL e containers separados para frontend e backend.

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
npm install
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
   - `CLOUDFLARE_TURN_KEY_ID`: ID da chave TURN criada no Cloudflare Realtime;
   - `CLOUDFLARE_TURN_API_TOKEN`: token secreto associado à chave TURN;
   - `CLOUDFLARE_TURN_TTL_SECONDS`: opcional, `3600` por padrão (mínimo 300, máximo 172800).
4. Gere um domínio público. A verificação de saúde usa `/health`.

### Serviço frontend

1. Deixe o **Root Directory** como `/`.
2. O Railway usará `railway.toml` e `Dockerfile.frontend` automaticamente.
3. Crie `NEXT_PUBLIC_API_URL` como variável de build, usando o domínio público HTTPS do backend.
4. Gere o domínio e faça um novo deploy depois de definir a URL da API.

O valor de `NEXT_PUBLIC_API_URL` entra no bundle durante o build. Se o domínio da API mudar, é necessário reconstruir o frontend. Como a sessão usa cookie entre dois domínios Railway, ambos precisam estar em HTTPS e `FRONTEND_URL` deve coincidir exatamente com a origem do navegador.

As variáveis `CLOUDFLARE_TURN_*` pertencem **somente ao backend**. Nunca use o prefixo `NEXT_PUBLIC_` nelas. O backend troca o token secreto por usuário e senha TURN temporários; apenas essas credenciais curtas chegam ao navegador, pois o próprio WebRTC precisa delas para autenticar no relay. Elas são renovadas antes de expirar sem interromper a sala.

## Como entram os amigos

1. A primeira pessoa a usar **Solicitar cadastro** vira administradora e já entra.
2. As demais enviam nome, e-mail e senha e recebem o estado pendente.
3. O administrador recebe um link por e-mail ou abre a faixa **Administração** no topo da sala.
4. Depois da aprovação, o amigo entra normalmente, abre o link copiado da sala e clica na sala de voz.

## Limites importantes

- DRM da Paramount+ pode gerar tela preta ou remover o áudio capturado. O projeto não contorna DRM.
- O modal do Concord configura qualidade e áudio, mas navegadores sempre exigem seu próprio seletor protegido para escolher a tela, janela ou aba.
- O player sincronizado aceita URLs diretas de mídia compatíveis com o elemento de vídeo do navegador, como MP4 e WebM. Páginas de serviços como YouTube ou Paramount+ devem ser usadas pela transmissão de tela; o Concord não contorna DRM nem controla players externos.
- WebRTC criptografa o tráfego, mas os participantes podem descobrir o IP um do outro. “P2P” não significa anonimato.
- Os STUN públicos do Google ficam em primeiro lugar; servidores públicos adicionais são apenas tentativas de fallback e podem ficar indisponíveis sem aviso. Quando a conexão direta é bloqueada por NAT simétrico, CGNAT ou firewall, o WebRTC passa automaticamente a mídia pelo TURN da Cloudflare. Sem o ID e o token `CLOUDFLARE_TURN_*`, o sistema volta ao comportamento STUN/P2P anterior.
- A sala usa topologia mesh: cada participante envia mídia diretamente a todos os demais. Funciona bem para grupos pequenos, mas o consumo de upload cresce a cada pessoa adicionada. Para conter isso, a transmissão de tela respeita um orçamento de upload de 6 Mbps dividido entre os participantes: entrar mais gente reduz a qualidade de cada fluxo em vez de saturar a conexão de quem transmite.
- Microfone e compartilhamento de tela exigem HTTPS fora de `localhost`.

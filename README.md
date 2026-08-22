# Círculo Party

Sala privada para assistir a uma aba da Paramount+ com amigos. A aplicação tem frontend React/Vinext, API ASP.NET Core e PostgreSQL. Tela, áudio, chamada de voz e chat trafegam diretamente entre os dois navegadores por WebRTC; o backend cuida apenas das contas e aprovações.

## Funcionalidades

- captura de tela em até 1920×1080, 30 fps e áudio opcional da aba;
- chamada de voz, chat P2P e votação para pausar;
- servidores e salas de texto ou voz criados pelos próprios usuários;
- histórico persistente e independente em cada sala;
- medidor de atividade do microfone, silenciar e reativar;
- modal de configuração da transmissão e botão para encerrá-la;
- login próprio do Círculo; a senha da Paramount+ continua somente no site oficial;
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
cd /mnt/c/Users/lucas/Documents/ChatGPT/finneCall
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
   - `EMAIL_FROM`: remetente verificado, por exemplo `Círculo Party <contas@seudominio.com>`.
4. Gere um domínio público. A verificação de saúde usa `/health`.

### Serviço frontend

1. Deixe o **Root Directory** como `/`.
2. O Railway usará `railway.toml` e `Dockerfile.frontend` automaticamente.
3. Crie `NEXT_PUBLIC_API_URL` como variável de build, usando o domínio público HTTPS do backend.
4. Gere o domínio e faça um novo deploy depois de definir a URL da API.

O valor de `NEXT_PUBLIC_API_URL` entra no bundle durante o build. Se o domínio da API mudar, é necessário reconstruir o frontend. Como a sessão usa cookie entre dois domínios Railway, ambos precisam estar em HTTPS e `FRONTEND_URL` deve coincidir exatamente com a origem do navegador.

## Como entram os amigos

1. A primeira pessoa a usar **Solicitar cadastro** vira administradora e já entra.
2. As demais enviam nome, e-mail e senha e recebem o estado pendente.
3. O administrador recebe um link por e-mail ou abre a faixa **Administração** no topo da sala.
4. Depois da aprovação, o amigo entra normalmente e usa o convite P2P da sala.

## Limites importantes

- DRM da Paramount+ pode gerar tela preta ou remover o áudio capturado. O projeto não contorna DRM.
- O modal do Círculo configura qualidade e áudio, mas navegadores sempre exigem seu próprio seletor protegido para escolher a tela, janela ou aba.
- WebRTC criptografa o tráfego, mas os participantes podem descobrir o IP um do outro. “P2P” não significa anonimato.
- Sem TURN, certas redes corporativas, CGNATs ou firewalls podem impedir a conexão.
- O fluxo atual conecta um anfitrião e um amigo. Grupos maiores exigem sinalização e uma topologia mesh ou SFU.
- Microfone e compartilhamento de tela exigem HTTPS fora de `localhost`.

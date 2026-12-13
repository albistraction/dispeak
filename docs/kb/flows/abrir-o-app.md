---
type: flow
id: abrir-o-app
title: Abrir o app (página inicial ou app, configuração de conexão)
module: plataforma
entrypoints: ["GET / (frontend/app/page.tsx)", "GET /__dispeak/config", "GET /__dispeak/version", "GET /api/auth/me", "GET /api/app-version"]
tables: [sessions, users]
confidence: alta
---
# Abrir o app (página inicial ou app, configuração de conexão)

## Em uma frase

Ao abrir o endereço do Dispeak, o servidor do frontend decide **antes de desenhar qualquer coisa** se mostra a página inicial pública (para quem nunca entrou) ou o app. Ele entrega junto o endereço do backend lido **na hora**, de modo que trocar de backend não exige recompilar nada, e protege a página com cabeçalhos de segurança.

**Entrada:** a visita a "/" (navegador ou app desktop) · **Saída:** página inicial, tela de entrar/cadastrar, ou o workspace de quem já está logado
**Dispara por:** abrir o site, abrir o app desktop, clicar num link de convite ou de redefinição de senha

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  participant F as Servidor do frontend
  participant N as Navegador
  participant API
  Pessoa->>F: GET /
  F->>F: tem marcador de sessão? é o app desktop? tem parâmetro?
  alt visitante novo
    F-->>N: página inicial (Entrar / baixar o app)
  else quem já entrou, app desktop ou link
    F-->>N: app + <meta dispeak-config> com o endereço do backend + CSP
    N->>API: GET /api/auth/me (com o cookie de sessão)
    alt sessão válida
      API-->>N: a pessoa → workspace
    else sem sessão
      API-->>N: 401 → tela de entrar/cadastrar
    end
  end
```

## Linha do tempo

### 1. Página inicial ou app?

O servidor do frontend olha três coisas: se o navegador tem o **marcador de sessão** (um cookie simples, `dispeak-session`, que o próprio app grava ao confirmar o login e que dura 30 dias, como a sessão), se quem pede é o **app desktop** (que se identifica no user agent) e se o endereço traz algum parâmetro (como `?entrar=1`, do botão Entrar). Só o visitante sem nada disso vê a página inicial. O cookie de sessão de verdade costuma morar no domínio do backend, então o frontend não o enxerga; por isso existe o marcador. Um pequeno script também roda antes da primeira pintura e manda direto para o app quem chega com um **link de convite** ou de **redefinição de senha** (que vêm depois do `#`, invisíveis ao servidor).

- **Entra:** cookies, user agent, parâmetros · **Sai:** página inicial ou o portão de conta
- <details><summary>Código</summary>

  `frontend/app/page.tsx:8-13` · regra `shouldShowLanding` e script `LANDING_GATE_SCRIPT` em `frontend/app/landing/landing-route.ts`
  </details>

### 2. Entregar a configuração de conexão

O endereço do backend **não fica gravado** no código do frontend. A cada requisição, o servidor do frontend lê a variável `API_URL` (e `MEDIA_CDN_URL`, para os arquivos) e põe na página uma etiqueta `<meta name="dispeak-config">`. O navegador lê essa etiqueta na primeira vez que precisa falar com o backend, não antes. O app desktop, que não lê o HTML para isso, busca o mesmo conteúdo em `/__dispeak/config`. Por isso, trocar o backend é só reiniciar o serviço com outra variável ([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md)). Servidores STUN/TURN e ingressos também vêm do backend na hora de usar, nunca do frontend.

- **Sai:** `{apiUrl, mediaCdnUrl}`, só endereços públicos e nenhum segredo
- **Dá errado quando:** `API_URL` ausente → cai no endereço de desenvolvimento (`localhost:8080`); etiqueta corrompida → usa a variável do servidor
- <details><summary>Código</summary>

  `frontend/app/runtime-config.ts` · `frontend/app/layout.tsx` · `frontend/worker/runtime-config-endpoint.ts` · uso `apiUrl()` em `frontend/app/api-client.ts:41-47`
  </details>

### 3. Proteger a página

Toda resposta sai com cabeçalhos de segurança:
- a página não pode ser embutida em outro site;
- não envia de onde a pessoa veio;
- só a própria página pode usar câmera, microfone e captura de tela;
- uma **política de conteúdo** (CSP) diz de onde a página pode carregar scripts e com quem pode conversar.

A conexão em tempo real (`wss:`) só é liberada para o backend **deste ambiente**, calculado da mesma `API_URL`. Fora isso, só entram o player do YouTube e o que for `https:`. Uma origem de terceiro nova precisa ser acrescentada à mão nessa política.

- <details><summary>Código</summary>

  `contentSecurityPolicy` e cabeçalhos em `frontend/worker/index.ts`
  </details>

### 4. Conferir a sessão

O app pergunta ao backend quem é a pessoa (`/api/auth/me`), mandando o cookie de sessão. Enquanto isso, já pede adiantado a lista de servidores, amigos e conversas, para o workspace abrir rápido. Com sessão válida, abre o workspace e grava o marcador de sessão; sem ela, mostra a tela de entrar e cadastrar e apaga o marcador ([login e sessão](login-e-sessao.md)). Um link `#reset-password=` abre direto em "Criar nova senha" ([recuperação de senha](recuperacao-de-senha.md)); um link `#invite=` leva ao [convite](convite-e-entrada-no-servidor.md) depois de entrar.

- **Lê:** [sessions](../database/principal/contas/sessions.md), [users](../database/principal/contas/users.md)
- **Sai:** a pessoa logada ou a tela de entrar
- **Dá errado quando:** a sessão venceu no meio do uso → "Sua sessão expirou. Entre novamente."
- <details><summary>Código</summary>

  `frontend/app/account-gate.tsx:35-72`
  </details>

### 5. Avisar que há versão nova

O serviço informa o commit que está no ar (`/__dispeak/version`). A esteira de publicação do app desktop usa isso para só lançar o app depois que a página do mesmo commit estiver servindo. O backend informa a versão do frontend em `/api/app-version`, e o app desktop usa isso para recarregar quando sai versão nova.

- <details><summary>Código</summary>

  `frontend/worker/version.ts` · `backend/Endpoints/SystemEndpoints.cs:31-34` · `.github/workflows/desktop-release.yml`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| App desktop | Nunca vê a página inicial; vai direto ao login ou ao workspace |
| Quem saiu da conta | O marcador é apagado e a próxima visita a "/" mostra a página inicial |
| Backend fora do ar | A página abre, mas a checagem de sessão falha e o app mostra a tela de entrar |

## Efeitos colaterais

Grava o cookie `dispeak-session` (só "1" ou vazio, sem dado da pessoa) no navegador. Nenhuma escrita no banco.

## Perguntas em aberto

- O documento de projeto diz que o frontend é publicado como Cloudflare Worker, mas o próprio arquivo de entrada diz que "roda em `vinext start`" e lê o commit de `RAILWAY_GIT_COMMIT_SHA`. Hoje o frontend roda no Railway, na Cloudflare ou nos dois? (Procurei em `frontend/worker/index.ts`, `frontend/worker/version.ts` e `CLAUDE.md`.)
- `/__concord/config` e `/__concord/version` são mantidos para cópias antigas do app desktop e para a esteira. Quando podem ser removidos?
- O fallback para as variáveis antigas `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_MEDIA_CDN_URL` ainda é necessário em algum ambiente? O comentário em `runtime-config.ts` diz que é transitório.

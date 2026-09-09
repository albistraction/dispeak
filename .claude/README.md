# Pasta Claude — Concord

Configuração de agentes e documentação viva do projeto **Concord** (sala privada
para assistir junto, com voz e chat).

## Como está organizado

```
.claude/
├── README.md              # este arquivo — índice e roadmap de agentes
├── agents/
│   ├── dev-concord.md     # ✅ ATIVO — agente de desenvolvimento
│   ├── webrtc-media.md    # ✅ ATIVO — sinalização, ICE, SDP, mesh vs SFU
│   └── backend-dotnet.md  # ✅ ATIVO — ASP.NET Core, Npgsql, migrations
├── docs/
│   ├── arquitetura.md     # mapa do sistema, camadas, fluxos, contratos
│   ├── convencoes.md      # regras de código obrigatórias (front, back, testes)
│   └── design-system.md   # o layout retrô: tokens, classes, componentes
└── plans/
    ├── transmissao-unica-sfu.md  # ▶ PLANO ATIVO — SFU: 1 upload para N pessoas
    └── webparty.md              # parado — navegador no servidor (ver §2.1 de lá)
```

O arquivo `CLAUDE.md` na raiz é o ponto de entrada carregado automaticamente e
aponta para estes documentos.

Para navegação pesquisável por qualquer agente (endpoints, tabelas, símbolos,
fluxos, riscos de cada área), veja o índice em
[`docs/agent-index/README.md`](../docs/agent-index/README.md) e o `AGENTS.md`
na raiz — complementam, e em pontos onde divergem, corrigem, os três
documentos acima.

## Agentes ativos

| Agente | Arquivo | Função |
|---|---|---|
| `dev-concord` | [agents/dev-concord.md](agents/dev-concord.md) | Implementa features respeitando arquitetura, convenções e o design system retrô |
| `webrtc-media` | [agents/webrtc-media.md](agents/webrtc-media.md) | Sinalização, SDP, ICE, renegociação, mesh vs SFU, codecs, diagnóstico de "tela preta / sem áudio" e sessão sincronizada |
| `backend-dotnet` | [agents/backend-dotnet.md](agents/backend-dotnet.md) | ASP.NET Core, Npgsql cru, migrations idempotentes, rate limiting, ProblemDetails |

Uso: `Task` com `subagent_type: "<nome-do-agente>"`, ou `@<nome-do-agente>` no prompt.

`webrtc-media` e `backend-dotnet` foram promovidos do roadmap abaixo: o
`Program.cs` já passou de ~900 linhas (gatilho era ~400) e a Fase 1 da
WebParty (sessão sincronizada, malha ICE com fallback pra relay) já está em
uso real, com bugs de produção sendo corrigidos.

## Roadmap de agentes (previstos, ainda não criados)

Criados sob demanda, à medida que o projeto crescer:

| Agente previsto | Quando criar | Escopo |
|---|---|---|
| `revisor-concord` | quando houver PRs com mais de um autor | Revisa diff contra `convencoes.md` e `design-system.md`; procura regressão de CSP, cookie, validação e strings pt-BR |
| `infra-deploy` | ao adicionar o 3º serviço (WebParty) | Docker Compose, Railway, variáveis de ambiente, CSP do worker, healthchecks, dimensionamento |
| `qa-testes` | quando a suíte passar de um arquivo | Amplia `tests/`, cria smoke test de sala, testa regressão de contrato da API |
| `seguranca-privacidade` | antes de qualquer deploy público da WebParty | Revisa CSP, cookies cross-site, isolamento de perfil do navegador servidor, ToS/DRM, exposição de IP no P2P |
| `design-retro` | se o CSS passar de ~150 linhas ou entrar novo tema | Guardião do visual 2000s: só estende `globals.css`, nunca introduz utilitário Tailwind solto no JSX |

> Enquanto não existirem, o `dev-concord` acumula essas responsabilidades — o
> arquivo dele já traz as regras correspondentes.

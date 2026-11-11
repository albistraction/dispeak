# Pasta Claude — Dispeak

Configuração nativa do Claude Code para o projeto. O ponto de entrada é o
[`CLAUDE.md`](../CLAUDE.md) da raiz; o relatório que explica esta estrutura é
[`docs/architecture/governance-report.md`](../docs/architecture/governance-report.md).

```
.claude/
├── settings.json # atribuição desligada, permissões, negações de leitura, hooks
├── hooks/        # session-snapshot.mjs: foto do repositório no início da sessão
├── rules/        # regras por diretório (frontmatter `paths`), carregadas sob demanda
├── agents/       # subagentes: dev-dispeak, frontend-dispeak, revisor-dispeak, midia-webrtc
├── skills/       # procedimentos: implement-feature, fix-bug, refactor-code,
│                 #   database-migration, architecture-change, review-change,
│                 #   update-documentation
├── docs/         # documentação viva: arquitetura, convenções, design system
├── plans/        # planos históricos (ver plans/README-status.md)
└── worktrees/    # worktrees git de outras sessões — leitura negada no settings.json
```

## Agentes

Cada agente fixa o próprio `model` no frontmatter: o custo segue a dificuldade
do trabalho, não o modelo que a sessão principal estiver usando.

| Agente | Função | Ferramentas | Modelo |
|---|---|---|---|
| [`dev-dispeak`](agents/dev-dispeak.md) | Implementa e integra mudanças em qualquer camada | todas de edição + Skill | `inherit` (o da sessão) |
| [`frontend-dispeak`](agents/frontend-dispeak.md) | Telas, componentes e estilo, conferidos por captura | edição + Skill | `sonnet` |
| [`revisor-dispeak`](agents/revisor-dispeak.md) | Revisão independente de diff (correção, regras, segurança) | só leitura + Bash | `sonnet` |
| [`midia-webrtc`](agents/midia-webrtc.md) | Diagnóstico de voz/tela/webcam/reconexão/SFU; entrega causa e plano | só leitura + Bash | `opus` |

Critérios de escolha: tabela "Skills e agentes" do `CLAUDE.md`. Nenhum agente
tem a ferramenta `Agent`: subagente não abre outro subagente, então não há
cadeia de contextos frios — quem delegou integra o resultado.

Agentes considerados e **não** criados (as responsabilidades cabem numa
skill ou no `dev-dispeak`): banco (o schema é append-only e simples →
skill `database-migration`), segurança (→ checklist do `revisor-dispeak`),
testes (→ regras de `tests.md`), DevOps (→ regra `edge-deploy.md`),
arquitetura (→ skill `architecture-change`), design (→ regra `ui.md` +
`design-system.md`).

## Hooks e permissões

- **`SessionStart` → `hooks/session-snapshot.mjs`**: injeta branch, último
  commit, distância do remoto, arquivos alterados, tamanho atual de
  `room-client.tsx`/`workspace-client.tsx` e itens abertos do `TODO.md`. Tudo
  calculado com git e leitura de arquivo, nada escrito à mão — não envelhece.
- **`permissions.deny`**: o `Read` é negado em `node_modules`, `dist`,
  `.vinext`, `bin`, `obj` e `.claude/worktrees`, que o `CLAUDE.md` já mandava
  não abrir; agora é garantido pela ferramenta, não pela memória do agente.
- **`permissions.allow`**: lint, testes, governança e git só de leitura rodam
  sem pedir confirmação.

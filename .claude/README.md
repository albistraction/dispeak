# Pasta Claude — Dispeak

Configuração nativa do Claude Code para o projeto. O ponto de entrada é o
[`CLAUDE.md`](../CLAUDE.md) da raiz; o relatório que explica esta estrutura é
[`docs/architecture/governance-report.md`](../docs/architecture/governance-report.md).

```
.claude/
├── rules/        # regras por diretório (frontmatter `paths`), carregadas sob demanda
├── agents/       # subagentes: dev-dispeak, revisor-dispeak, midia-webrtc
├── skills/       # procedimentos: implement-feature, fix-bug, refactor-code,
│                 #   database-migration, architecture-change, review-change,
│                 #   update-documentation
├── docs/         # documentação viva: arquitetura, convenções, design system
├── plans/        # planos históricos (ver plans/README-status.md)
└── worktrees/    # worktrees git de outras sessões — não é contexto, não ler
```

## Agentes

| Agente | Função | Ferramentas |
|---|---|---|
| [`dev-dispeak`](agents/dev-dispeak.md) | Implementa e integra mudanças em qualquer camada | todas de edição |
| [`revisor-dispeak`](agents/revisor-dispeak.md) | Revisão independente de diff (correção, regras, segurança) | só leitura + Bash |
| [`midia-webrtc`](agents/midia-webrtc.md) | Diagnóstico de voz/tela/webcam/reconexão/SFU; entrega causa e plano | só leitura + Bash |

Critérios de escolha: tabela "Skills e agentes" do `CLAUDE.md`.

Agentes considerados e **não** criados (as responsabilidades cabem numa
skill ou no `dev-dispeak`): banco (o schema é append-only e simples →
skill `database-migration`), segurança (→ checklist do `revisor-dispeak`),
testes (→ regras de `tests.md`), DevOps (→ regra `edge-deploy.md`),
arquitetura (→ skill `architecture-change`), design (→ regra `ui.md` +
`design-system.md`).

# AGENTS.md — entrada para agentes de qualquer ferramenta

Dispeak: sala privada para um grupo pequeno assistir algo junto, com voz,
tela, chat e votação de pausa. React 19 + vinext no frontend, ASP.NET Core 10
(`Circulo.Api`) no backend, PostgreSQL, WebRTC.

**As instruções canônicas estão em [`CLAUDE.md`](CLAUDE.md) e valem para
qualquer agente**: não negociáveis, onde está cada coisa, como descobrir
contexto e comandos. Este arquivo existe só para ferramentas que procuram
`AGENTS.md` e não repete aquele conteúdo.

Se a sua ferramenta não é o Claude Code, ela não carrega sozinha o que o
Claude Code carrega. Faça à mão:

| O Claude Code faz sozinho | Faça você |
|---|---|
| carrega `.claude/rules/*.md` quando um arquivo do `paths` do frontmatter é lido | antes de editar, leia as regras cujo `paths` casa com os arquivos que vai tocar |
| escolhe a skill pela descrição | siga o procedimento de `.claude/skills/<nome>/SKILL.md` indicado na tabela "Skills e agentes" do `CLAUDE.md` |
| delega a subagentes de `.claude/agents/` | ignore; os procedimentos das skills bastam |

Antes de concluir: `npm run lint`, `npm test` (inclui `check:governance`),
`npm run test:backend` se tocou o backend, `npm run format:check` para o .NET.

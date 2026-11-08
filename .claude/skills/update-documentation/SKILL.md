---
name: update-documentation
description: Atualiza o índice técnico do Dispeak (docs/agent-index/*.md, index.json, docs/modules/index.md, diagramas) depois de uma mudança estrutural — rota, tabela, mensagem WS/datachannel, módulo, arquivo de código, variável de ambiente. Use ao final de qualquer implementação que mude estrutura, ou quando check:governance acusar arquivo não catalogado ou link quebrado.
---

# Atualizar documentação

**Objetivo**: manter o índice fiel ao código (DOC-01), sem criar resumo novo do
que já está escrito.

## Procedimento

1. **O que mudou**: `git diff --name-status` e o diff; classifique cada
   mudança: arquivo novo/removido, rota, tabela, evento, env, decisão.
2. **Onde registrar** (só o que se aplica):
   | Mudança | Arquivo |
   |---|---|
   | arquivo de código novo | `index.json` → `modules[].files` do módulo + `files[]` com `purpose` |
   | rota HTTP/WS | `docs/agent-index/api.md` (`[ENDPOINT:…]`) + `modules[].endpoints` |
   | tabela/coluna | `docs/agent-index/database.md` (`[TABLE:…]`) |
   | mensagem WS/datachannel | `docs/agent-index/realtime.md` (`[EVENT:…]`) + `modules[].events` |
   | variável de ambiente | `frontend/.env.example`/`backend/.env.example`, `README.md`, `deployment.md` (`[ENV:…]`) |
   | módulo novo | `index.json` + linha em `docs/modules/index.md` |
   | decisão de arquitetura | ADR em `docs/adr/` + `.claude/docs/arquitetura.md` |
   | fronteira/integração nova | diagrama em `docs/diagrams/` |
   | documento divergente do código | corrija o documento; se não souber a verdade, `unresolved.md` |
3. **Editar** preservando o formato de cada arquivo (no `index.json`, arrays
   numa linha e um objeto por linha em `files`).
4. **Validar**: `npm run check:governance`.

## Restrições

Não copie código para a documentação; cite `arquivo:linha` ou símbolo. Não
escreva fluxo que não foi confirmado no código — marque "não confirmado".

## Resultado esperado

`check:governance` limpo e cada mudança estrutural registrada em um só lugar
canônico.

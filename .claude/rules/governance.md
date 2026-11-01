---
paths:
  - "CLAUDE.md"
  - "AGENTS.md"
  - ".claude/**/*.md"
  - "docs/**"
  - "tools/**"
---

# Documentação e governança

- **DOC-01** mudança estrutural atualiza `docs/agent-index/` e `index.json` na mesma mudança (skill `update-documentation`).
- **DOC-02** links relativos válidos.
- **DOC-03** IDs citados existem em `docs/architecture/rules.md`; agente/skill com frontmatter válido; `paths` das regras casam com arquivos reais.
- Não crie resumo novo do que já está documentado: aponte para o documento existente.
- Validação: `npm run check:governance` (também roda dentro de `npm test` por `tests/governance.test.mjs`).

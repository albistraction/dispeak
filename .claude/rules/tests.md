---
paths:
  - "tests/**"
  - "desktop/Concord.Desktop.Tests/**"
---

# Testes

Cobertura e lacunas: `docs/agent-index/testing.md`.

- `tests/*.test.mjs`: `node --test`, importam `.ts` direto (Node ≥ 22.18). `npm test` builda antes.
- `tests/backend/`: xunit (`npm run test:backend`). `desktop/Concord.Desktop.Tests/`: xunit, só Windows.
- **TST-01** feature = asserção nova; bug = teste de regressão que falha antes da correção.
- **TST-02** o baseline é verde (0 erros de lint, todos os testes passando): nenhuma falha é aceitável na entrega.
- **TST-03** comportamento se testa executando o módulo; regex sobre o fonte só trava invariantes. Extraiu lógica? Atualize as regex que apontavam para o lugar antigo.
- Não apague nem afrouxe uma asserção de invariante arquitetural (ex.: `livekit`, `voice-enhance`) sem decisão registrada.

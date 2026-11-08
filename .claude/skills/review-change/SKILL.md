---
name: review-change
description: Revisa um diff do Concord (working tree, branch ou PR) contra as regras do projeto e procura defeitos e riscos de segurança antes de commit ou PR. Use quando pedirem "revisar", "review", "está pronto para commit?", "checa o diff", ou ao concluir uma entrega delegada. Complementa o /code-review e o /security-review genéricos com os invariantes do Concord.
---

# Revisar mudança

**Objetivo**: achar o que quebraria em produção ou violaria uma regra M, com
evidência. Para revisão independente em contexto limpo, delegue ao agente
`revisor-concord`.

## Procedimento

1. **Escopo**: `git diff --stat` (e `git diff <base>...HEAD` para branch).
   Leia o diff, não os arquivos inteiros; abra contexto só onde o diff não basta.
2. **Correção**: estado React vs `useRef`, cleanup de efeito, corridas
   assíncronas (`epoch`/`active`), `await` sem tratamento, nulos, off-by-one,
   SQL sem parâmetro.
3. **Checklist do Concord** (cada item com arquivo:linha se falhar):
   - [ ] ARQ-01: nada de áudio/vídeo da chamada chegando ao backend.
   - [ ] ARQ-06/07: origem nova está na CSP de `frontend/worker/index.ts` e no teste; nada de TURN/ticket fixo.
   - [ ] SEC-01/02: cookie e tokens no padrão; nada de segredo em código, log ou doc.
   - [ ] SEC-03: variável nova em `frontend/.env.example`.
   - [ ] BE-01/02: autorização primeiro; erro `{ message }` pt-BR; `PublicUser`.
   - [ ] DB-01: statement novo só no fim de `InitializeAsync`; nenhum editado.
   - [ ] FE-01/04/06: `api<T>()`, sem estado global, chaves de storage intactas.
   - [ ] UI: tokens (não cor stock), `frontend/app/ui/`, Remix Icon, dois temas, pt-BR.
   - [ ] Contrato consumido (rota, mensagem, chave) não renomeado.
   - [ ] Teste novo cobre o comportamento; nenhuma asserção afrouxada.
   - [ ] DOC-01: `index.json`/`docs/agent-index/` atualizados.
4. **Rodar**: `npm run lint`, `npm test` e `npm run test:backend` se backend;
   o baseline é verde, então qualquer falha é do diff.

## Resultado esperado

Lista de achados ordenada por gravidade, cada um com arquivo:linha, cenário
concreto de falha e correção sugerida; itens do checklist que passaram; o que
não pôde ser verificado. Sem achado inventado: na dúvida, marque como
"plausível" e diga o que confirmaria.

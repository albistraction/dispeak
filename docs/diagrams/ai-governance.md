# Governança para agentes: contexto, roteamento e validação

Como um agente sai do pedido até a entrega, carregando o mínimo de contexto.

```mermaid
flowchart TD
  ask["Pedido do usuário"] --> claude["CLAUDE.md<br/>(sempre carregado: índice + não negociáveis)"]
  claude --> route{"Tipo de tarefa"}
  route -- "pergunta / ajuste local" --> main["Agente principal"]
  route -- "feature" --> sf["skill implement-feature"]
  route -- "bug" --> sb["skill fix-bug"]
  route -- "refatoração" --> sr["skill refactor-code"]
  route -- "schema" --> sd["skill database-migration"]
  route -- "fronteira / topologia" --> sa["skill architecture-change<br/>ADR + aprovação"]
  route -- "diagnóstico de mídia" --> am["agente midia-webrtc<br/>(só leitura)"]
  sf -- "grande ou multicamada" --> dev["agente dev-dispeak"]

  main & sf & sb & sr & sd & dev --> mod["docs/modules/index.md<br/>→ index.json → seção do doc do módulo"]
  mod --> code["Grep do símbolo → trecho → chamadores"]
  code --> rules[".claude/rules/*<br/>(carregadas pelo paths do arquivo lido)"]
  rules --> impl["Implementação"]
  am --> dev
  impl --> val["npm run lint · npm test (+ governança)<br/>npm run test:backend"]
  val --> rev{"Risco alto?<br/>auth, mídia, schema, CSP"}
  rev -- "sim" --> ar["agente revisor-dispeak<br/>(contexto limpo)"]
  rev -- "não" --> sv["skill review-change"]
  ar & sv --> doc["skill update-documentation"]
  doc --> done["Integrador confere diff e contagens<br/>contra o baseline"]
```

**O que é automático**: carregamento do `CLAUDE.md`, das regras por `paths` e
das descrições de skills/agentes (Claude Code); `npm test` e
`check:governance`. **O que depende do agente seguir o texto**: escolher a
skill, ler só a seção certa, pedir aprovação de ADR.

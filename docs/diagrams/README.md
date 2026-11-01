# Diagramas

Todos em Mermaid e baseados no código do commit `9d7dac1` em diante (fontes
citadas em cada arquivo). Nível C4 indicado no título.

| Arquivo | Mostra |
|---|---|
| [system-context.md](system-context.md) | C4 nível 1: pessoas e sistemas externos |
| [containers.md](containers.md) | C4 nível 2: aplicações, banco, cache e serviços Cloudflare, com protocolos |
| [components.md](components.md) | C4 nível 3: componentes internos do frontend e do backend |
| [request-flow.md](request-flow.md) | Sequência: entrar numa sala de voz |
| [module-dependencies.md](module-dependencies.md) | Grafo de dependências entre módulos, **gerado** de `index.json` |
| [ai-governance.md](ai-governance.md) | Descoberta de contexto, escolha de skill/agente e validação |

`module-dependencies.md` é regenerado com `node tools/check-governance.mjs --write`;
o `check:governance` falha se ele divergir do `index.json`.

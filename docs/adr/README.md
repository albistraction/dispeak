# Decisões de arquitetura (ADR)

Decisão nova que muda fronteira, topologia de mídia, processo ou uma regra
"Não negociável" ganha um arquivo `NNNN-titulo-curto.md` aqui, criado pela
skill `architecture-change` **antes** do código.

## Decisões já tomadas (registradas antes deste diretório)

Não foram reescritas como ADR para não duplicar texto; a fonte está na coluna
"Onde".

| Data | Decisão | Onde |
|---|---|---|
| 2026-08-23 | Malha P2P com orçamento de upload; sem LiveKit | `.claude/plans/README-status.md`, `tests/rendered-html.test.mjs` (`livekit`) |
| 2026-09-06 | Tela pelo Cloudflare Realtime SFU com fallback mesh (supera em parte a de 2026-08-23) | commit `7528067`; `.claude/docs/arquitetura.md` |
| 2026-09-10 | Tailwind no JSX substitui as classes semânticas retrô | `CLAUDE.md`, `.claude/docs/design-system.md` |
| 2026-09-14 | Hub WebSocket por sessão (`/ws/workspace`) substitui polling de workspace | commit `cdc633f`; `.claude/docs/convencoes.md` §2 |
| 2026-10-26 | Layout de comunidade permitido, sem assets de terceiros | `CLAUDE.md`, `.claude/docs/design-system.md` |
| 2026-10-29 | Round-trip de aprimoramento de áudio no backend removido; supressão só no navegador | `CLAUDE.md`, `tests/noise-suppression-ui.test.mjs` |

## ADRs

| Nº | Título | Status |
|---|---|---|
| [0001](0001-audio-fora-da-chamada.md) | "Nenhuma mídia no backend" vale para a mídia da chamada | aceita (2026-11-01) |
| [0002](0002-configuracao-de-conexao-em-runtime.md) | Configuração de conexão em runtime, sem `NEXT_PUBLIC_API_URL` | aceita e implementada (2026-11-01) |
| [0003](0003-simulcast-e-webcam-pelo-sfu.md) | Simulcast no SFU, webcam pelo SFU e TURN na sessão do SFU | aceita e implementada (2026-11-09) |
| [0004](0004-criptografia-ponta-a-ponta-no-sfu.md) | Criptografia ponta a ponta da mídia que passa pelo SFU | aceita e implementada (2026-11-09) |
| [0005](0005-codificacao-nativa-da-tela-no-desktop.md) | Codificação de vídeo nativa e sem cópia no Dispeak Desktop | aceita (2026-11-09), F0 implementada |
| [0006](0006-relatorio-automatico-de-qualidade.md) | Relatório automático de transmissão ruim (exceção estreita a SEC-04) | aceita e implementada (2026-11-11) |
| [0007](0007-desktop-linux-em-rust.md) | Dispeak Desktop para Linux em Rust (Chromium controlado por DevTools) | aceita (2026-11-17), F1 escrita, sem build no Linux ainda |
| [0008](0008-heroui-nos-componentes-compartilhados.md) | HeroUI v3 como base dos componentes compartilhados | aceita e implementada (2026-12-02), F1 e F2 |

## Modelo

```markdown
# NNNN — Título

- Status: proposta | aceita | substituída por NNNN | rejeitada
- Data: AAAA-MM-DD
- Regras afetadas: ARQ-xx, …

## Contexto
O problema e as restrições, com evidência (arquivo:linha, medição).

## Alternativas
1. Não mudar — consequência.
2. Opção A — resolve / custa / quebra.
3. Opção B — resolve / custa / quebra.

## Decisão
O que foi escolhido e por quê.

## Consequências
O que muda em código, custo, privacidade, operação; regras e diagramas a atualizar; como reverter.
```

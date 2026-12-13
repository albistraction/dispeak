---
type: decision
id: midia-ao-vivo-fora-do-backend
title: A mídia ao vivo da chamada nunca passa pelo backend
date: 2026-11-01
status: aceita
cards: []
---
# A mídia ao vivo da chamada nunca passa pelo backend

## Contexto

O Dispeak é uma sala privada para um grupo pequeno. A promessa é que nenhum servidor do Dispeak ouve ou vê a chamada. Ao mesmo tempo, o chat tem notas de voz gravadas e o soundboard toca clipes de som, e os dois precisam passar pelo backend (para o armazenamento R2 ou pelo proxy de mídia). Lida ao pé da letra, a regra antiga ("nenhuma mídia, sem exceções") mandaria remover esses dois recursos. Até 2026-10-29 havia ainda uma exceção que mandava o microfone a um serviço de melhoria de áudio no backend; ela foi removida.

## Decisão

- O backend **nunca recebe, processa, grava nem retransmite** a mídia ao vivo da chamada: microfone, webcam, tela e o som da tela, sem exceções. A supressão de ruído, inclusive o perfil "Forte", roda só no navegador ([ADR 0001](https://github.com/albistraction/dispeak/blob/main/docs/adr/0001-audio-fora-da-chamada.md), 2026-11-01).
- Anexos que a pessoa **decide publicar** no chat (imagem, GIF, figurinha, nota de voz) e os clipes do soundboard podem passar pelo backend.
- A voz vai direto entre os navegadores (malha P2P). A tela e a webcam passam pelo servidor de mídia da Cloudflare (SFU) **só cifradas ponta a ponta no navegador**, com a chave trocada pelo canal P2P. Nunca se publica nem se assiste pelo SFU em claro ([ADR 0004](https://github.com/albistraction/dispeak/blob/main/docs/adr/0004-criptografia-ponta-a-ponta-no-sfu.md), 2026-11-09).

## Por quê

| Alternativa | Por que não |
|---|---|
| Remover notas de voz e soundboard | Cumpre o texto antigo, mas perde dois recursos que não são a chamada |
| Manter "sem exceções" e anotar exceções | A regra ficaria dizendo uma coisa e valendo outra |
| Tudo em malha P2P, sem SFU | Ponta a ponta, mas o upload de quem transmite cresce a cada espectador |
| SFU sem cifra própria | A Cloudflare conseguiria ver a tela decifrada |

## Consequências

- O backend só faz sinalização: apresenta as pessoas, repassa descrições de conexão e guarda contas, salas e chat ([entrar na chamada](../flows/entrar-na-chamada-de-voz.md), [transmissão](../flows/compartilhar-e-assistir-transmissao.md)).
- Na voz P2P os participantes podem ver o IP uns dos outros; isso é um limite aceito e documentado.
- Navegador que não sabe cifrar quadros transmite pela malha em vez do SFU.
- Qualquer proposta de levar mídia ao vivo ao backend exige uma decisão explícita registrada antes de implementar.

# 0006 — Relatório automático de transmissão ruim

- Status: aceita e implementada (decisão do dono em 2026-11-11; extensão em 2026-11-12)
- Data: 2026-11-11
- Decidido por: dono do projeto
- Regras afetadas: SEC-04 (ganha uma exceção estreita), OBS-02, ARQ-01 (sem mudança: nada de mídia vai ao backend)

## Contexto

Engasgo de transmissão de tela só se diagnostica com o log de estatísticas dos
**dois** lados ao mesmo tempo: quem assiste (perda, NACK, PLI, congelamento,
camada recebida) e quem transmite (limitação do encoder, retransmissões, banda
de saída). Hoje esse log existe (`frontend/app/room-client/stream-log.ts`), mas
só enquanto o painel de depuração está aberto, e só chega ao dono se alguém
lembrar de clicar em "Copiar log" e colar — o que quase nunca acontece no
momento do problema. A decisão de 2026-11-10 dizia que o painel "só lê getStats
local, nada vai ao servidor", e SEC-04 proibia telemetria.

Evidência do caso que motivou: log do dono de 2026-11-11 20:18–20:20, espectador
em 960x386, 0–10 fps, ~60–150 pacotes perdidos/s, NACK 15–30/s, PLI ~1/s,
`availableIncomingBitrate` 5 kbps — e nenhum log do lado de quem transmitia.

## Alternativas

1. **Não mudar** — o diagnóstico continua dependendo de alguém copiar o log na
   hora; os casos reais continuam sem o lado de quem transmite.
2. **Telemetria contínua** (todo segundo de toda chamada ao servidor) — resolve
   o diagnóstico, mas é exatamente o que SEC-04 proíbe: volume, custo, e dado de
   uso de todo mundo o tempo todo. Rejeitada.
3. **Relatório só quando a transmissão está ruim de verdade**, com aviso e
   opção de desligar, destino só o e-mail do dono, conteúdo só estatística
   técnica — escolhida.

## Decisão

Opção 3, com escopo estreito:

- **O que vai**: só as linhas do log de estatísticas da transmissão de **tela**
  (RTP/decodificação/codificação, as mesmas de `formatStreamLog`), ~3 minutos
  (60 s antes da detecção + 120 s depois), de quem assiste e de quem transmite,
  mais um resumo do motivo. **Nunca** imagem, som, quadro, IP, candidato ICE ou
  SDP — o par de candidatos só entra pela banda estimada (`availableIncoming/OutgoingBitrate`).
- **Quando**: só com problema de rede sustentado e real (detecção pura em
  `frontend/app/room-client/quality-report.ts`, testada em `tests/quality-report.test.mjs`):
  ≥ 20 s com problema nos últimos 30 s, tela parada não conta, e quem assiste só
  conta enquanto a tela está de fato à vista (aba visível, chamada não
  minimizada, player com retângulo na página ou Picture-in-Picture dela).
- **Quem**: todos na chamada, ligado por padrão, com aviso discreto (toast
  "Relatório de qualidade da transmissão enviado") e opção de desligar em
  Configurações → Voz e vídeo (`dispeak-stream-quality-report`). Quem desligou
  não coleta, não dispara e não responde pedido.
- **Para onde**: `POST /api/calls/{roomId}/quality-reports` guarda as partes em
  `stream_quality_reports`/`stream_quality_report_parts` e um varredor em
  segundo plano manda **um** e-mail por transmissão ao `QUALITY_REPORT_EMAIL`
  (cai em `BUG_REPORT_EMAIL`) pelo Resend, com os logs anexados como `.jsonl`.
  No máximo 5 e-mails em 24 h, contados no banco. Acima disso nada sai (só log
  de aviso no backend).
- O pedido da parte do outro lado vai pelo datachannel P2P que já existe
  (`quality_report_request`); o backend não conhece o tipo.

## Consequências

- SEC-04 e o `CLAUDE.md` ("Sem analytics…") ganham a exceção apontando para
  este ADR. O check `no-analytics` não muda: ele barra pacotes de analytics de
  terceiros, e o relatório não usa nenhum.
- A promessa pública "não há analytics" continua verdadeira: não há rastreio de
  uso, só um diagnóstico técnico pontual com aviso e opt-out.
- Custo: no máximo 5 e-mails/dia no Resend; linhas no Postgres (partes de até
  512 KB). As partes ficam guardadas; limpeza fica para quando o volume pedir.
- Privacidade: o log identifica quem transmitia e quem assistia (nome e id no
  e-mail) — necessário para cruzar os dois lados — e nada além de números.
- Reverter: desligar o coletor (remover o efeito em `room-client.tsx`) e a rota;
  as tabelas ficam inertes.

## Extensão de 2026-11-12 — "clicou em Assistir e nunca abriu" (decisão do dono)

O dono aprovou (2026-11-12, resposta "sim") estender o relatório ao caso em que alguém clica em **Assistir** numa
transmissão de **tela** e ela nunca abre: a máquina de `frontend/app/room-client/live-watch.ts` chega a
`phase: "failed"` **sem** `reason: "ended"` e a pessoa vê "A mídia de fulano não chegou…". Sem o diagnóstico dos dois
lados no momento, não há como saber em que ponto o caminho parou (voz, anúncio, malha P2P, sessão SFU, assinatura).

- **Gatilho**: só `request.kind === "screen"` de outra pessoa (webcam e sessão sincronizada ficam de fora), erro que
  não é "a transmissão acabou" (`watchFailureReportable` em `frontend/app/room-client/watch-report.ts`, testada em
  `tests/watch-report.test.mjs`). No máximo 1 relatório por (quem transmite + transmissão) por página.
- **Quem assiste** guarda, enquanto o pedido está em "Conectando…", uma linha JSONL por segundo (`dir: "watch"`) e
  na falha manda a parte `viewer` pela mesma rota (`POST /api/calls/{roomId}/quality-reports`, `kind: "watch_failed"`).
  Campos: `at`, `t` (s desde o clique), `attempt`, `voice` (entrou na voz), `ready` (sinalização confirmada),
  `ws` (WebSocket aberto), `sessions`/`sharing` (sessões conhecidas de quem transmite e quantas dizem transmitir),
  `announced`, `transport` (mesh/sfu), `e2ee` (anúncio exige quadro cifrado), `sfuTracks` (quantidade), `pc`
  (connectionState), `ice` (iceConnectionState), `dc` (readyState do datachannel), `pair` (só o **tipo** do par
  escolhido, ex. `relay/host`), `sfu` (fase da sessão SFU), `sub` (fase da assinatura), `subErr` (mensagem de erro
  com URL, IP e identificadores longos trocados por marcadores, até 160 caracteres), `subTries`, `mesh` (pediu a
  cópia P2P), `rx` (o vídeo chegou), `problem`. A chave da transmissão é o `streamId` anunciado ou, sem anúncio,
  `sem-anuncio-<chave aleatória da página>`.
- **Quem transmite** recebe o pedido pelo datachannel (`quality_report_request` com `kind: "watch_failed"`, só se o
  canal estiver aberto — a resposta pode nunca vir, e a espera de 4 min do backend cobre isso) e responde **na hora**
  com o anel "out" da tela que envia (as mesmas linhas de estatística da decisão original), se houver, mais uma linha
  `dir: "sender-state"`: `sharing`, `announcing`, `sameStream` (o anúncio é da transmissão pedida), `sfuPublished`,
  `sfu` (fase da sessão SFU), `recovering`, `meshBridge`, `e2ee`, `meshViewers` (quantidade).
- **Nunca**: imagem, som, quadro, IP, endereço ou porta de candidato ICE, SDP, ticket ou token.
- **Mesmo opt-out, aviso e limites**: `dispeak-stream-quality-report` desligado = nada é coletado, nada dispara e
  pedido não tem resposta; mesmo toast; o limite de 5 e-mails em 24 h é contado na mesma tabela e **compartilhado** com
  os de transmissão ruim; uma transmissão nunca gera um segundo e-mail (`UNIQUE(broadcaster_id, stream_id)`).
- **E-mail**: a coluna `stream_quality_reports.kind` (`quality` | `watch_failed`, padrão `quality`; o primeiro a
  criar o relatório decide) muda o assunto para "Não conseguiu assistir — {quem transmite}" e o título do corpo.
- Reverter: remover em `room-client.tsx` os efeitos do diagnóstico do "Assistir" e o ramo `watch_failed` de `answerQualityReportRequest`; a coluna fica inerte.

## Extensão de 2026-12-02 — "chamada presa reconectando" e monitoramento da sinalização (pedido do dono)

O dono pediu (2026-12-02: "preparar o produto para monitoramento de transmissão e chamadas para resolver o problema"
de pessoas presas em "Reconectando" e do "Ao vivo" fantasma). Duas peças, nenhuma com mídia, IP, candidato ICE, SDP ou
token:

- **Relatório de conexão presa** (`kind: "connection"`): quando a chamada da própria pessoa fica sem conexão confirmada
  por tempo demais (episódio ≥ 45 s sem voltar, ou quando o cliente precisa refazer a conexão do zero), o navegador
  manda, **depois que a rede volta**, a linha do tempo do episódio pela mesma rota
  (`POST /api/calls/{roomId}/quality-reports`, `role: "sender"`, `broadcasterUserId` = a própria pessoa,
  `streamId: "conexao-<chave aleatória do episódio>"`). Conteúdo: fases da reconexão e o tempo em cada uma, tentativas,
  códigos de fechamento do WebSocket e o motivo local, status HTTP do pedido de entrada, resultado da retomada
  (retomou/sessão nova/expirada), estados dos pares WebRTC (só contagem por estado), se o watchdog refez a conexão,
  visibilidade da página e `navigator.onLine`. Mesmo opt-out (`dispeak-stream-quality-report`), mesmo toast. Uma parte
  só, sai na varredura seguinte, com **limite próprio de 5 e-mails em 24 h** (não disputa com os de transmissão). Todo
  relatório recebido também conta no contador `connection_report` e vira uma linha de aviso no log, mesmo além do limite.
- **Contadores da sinalização** (`backend/Realtime/SignalingMetrics.cs`): eventos do ciclo de vida da sessão de voz
  nesta instância (entradas, retomadas, retomadas expiradas, linger iniciado/expirado, sessão perdida, saídas, socket
  anormal, presença não confirmada, "Ao vivo" corrigido pelo heartbeat). Resumidos no log a cada 5 min e expostos ao
  administrador em `GET /api/admin/realtime` com o retrato das sessões conectadas (estado, idade, plataforma, se
  transmite e se há anúncio). Ficam no processo: nada sai para terceiros.
- Reverter: tirar o envio do relatório de conexão do cliente e o ramo `connection` de `QualityReportRules`; os
  contadores são só memória do processo.

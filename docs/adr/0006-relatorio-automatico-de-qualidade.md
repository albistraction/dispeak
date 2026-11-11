# 0006 — Relatório automático de transmissão ruim

- Status: aceita e implementada (decisão do dono em 2026-11-11)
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

---
type: flow
id: relatorio-automatico-de-qualidade
title: Relatório automático de problema (transmissão ruim, transmissão que não abriu, chamada presa)
module: transmissao
entrypoints: ["detecção no navegador (a cada 1 s)", "quality_report_request pelo canal P2P", "POST /api/calls/{roomId}/quality-reports", "job QualityReportService (a cada minuto)"]
tables: [stream_quality_reports, stream_quality_report_parts, users]
confidence: alta
---
# Relatório automático de problema

## Em uma frase

Quando uma transmissão de tela trava de verdade, quando alguém clica em Assistir e a tela nunca abre, ou quando a chamada de alguém fica presa reconectando, o navegador junta só as estatísticas técnicas daqueles minutos e o backend manda por e-mail ao dono do Dispeak, no máximo um por episódio e cinco por dia.

**Entrada:** estatísticas da conexão (perda de pacotes, quadros, estados), nunca imagem, som, IP ou candidato ICE · **Saída:** e-mail ao dono com o resumo e os logs em anexo `.jsonl`
**Dispara por:** a detecção automática no navegador; quem desligou em Configurações → Voz e vídeo não envia nem responde

## Visão geral

```mermaid
sequenceDiagram
  participant V as Quem assiste
  participant T as Quem transmite
  participant API
  participant Banco
  participant Job as Varredura (1 min)
  participant Resend
  V->>V: 20 s com problema em 30 s
  V->>V: grava mais 2 min (além dos 60 s guardados)
  V->>T: quality_report_request (canal P2P)
  T->>T: grava a mesma janela
  V->>API: POST /api/calls/{sala}/quality-reports (viewer)
  T->>API: POST /api/calls/{sala}/quality-reports (sender)
  API->>Banco: 1 relatório por transmissão + as partes
  loop a cada minuto
    Job->>Banco: pronto? dentro do limite de 5/24 h?
    Job->>Resend: e-mail ao dono
    Job->>Banco: emailed_at (ou skipped_reason)
  end
```

## Linha do tempo

### 1. Detectar o problema (navegador)

Sem nenhuma tela, o app lê a cada segundo as estatísticas da tela que a pessoa assiste e da que ela transmite, guardando sempre os últimos 60 segundos. Conta como problema **de rede real**: perda acima de 2%, retransmissões frequentes, bytes chegando sem quadro decodificado, queda para a camada de resolução baixa ou, para quem transmite, enviar menos da metade dos quadros que a fonte entrega. Tela parada de quem transmite **não** conta. Com 20 segundos de problema dentro de 30, dispara. Os outros dois casos: **transmissão que não abriu** (o pedido de Assistir terminou em erro que não seja "a transmissão acabou", desde 2026-11-12) e **chamada presa** (a pessoa ficou 45 s ou mais sem reconectar, ou o app precisou refazer a conexão do zero, desde 2026-12-02).

- **Entra:** estatísticas WebRTC · **Sai:** início da gravação
- **Dá errado quando:** a pessoa desligou a opção (chave `dispeak-stream-quality-report`, ligada por padrão) → nada acontece
- <details><summary>Código</summary>

  limiares em `frontend/app/room-client/quality-report.ts:1-40` · `frontend/app/room-client/watch-report.ts:1-6` · `frontend/app/room-client/connection-report.ts:1-12` · coletor em `frontend/app/room-client.tsx:1172`
  </details>

### 2. Gravar e pedir a parte do outro lado

O app grava mais 2 minutos (cerca de 3 minutos no total) e pede, pelo canal de dados direto entre os participantes, que o outro lado grave a mesma janela com o mesmo identificador: quem assiste pede a quem transmite; quem transmite pede a todos, e só quem assiste aquela tela responde. Assim o e-mail mostra os dois lados. No relatório de chamada presa só existe o lado da própria pessoa.

- **Sai:** mensagem `quality_report_request` (canal P2P, sem passar pelo backend)
- <details><summary>Código</summary>

  `startQualityReport` em `frontend/app/room-client.tsx:3253-3263` · resposta `answerQualityReportRequest` em `:3265`, recebida em `:4481`
  </details>

### 3. Enviar a parte ao backend

Cada lado envia a sua parte. O backend confere: o papel (quem assiste ou quem transmite) bate com quem está logado; o relatório de chamada presa é só da própria pessoa; o log tem até 512 KB; quem envia **e** quem transmitia têm acesso àquela chamada (canal de voz ou conversa direta). A primeira parte cria o relatório da transmissão; partes repetidas, de relatório já enviado ou além do limite de partes são descartadas sem erro. O app mostra o aviso "Relatório de qualidade da transmissão enviado".

- **Entra:** `reportId`, `role`, `broadcasterUserId`, `streamId`, `kind`, resumo (até 1000 caracteres) e log
- **Lê:** acesso à chamada · **Grava:** [stream_quality_reports](../database/principal/transmissao/stream_quality_reports.md) (um por quem transmite + transmissão), [stream_quality_report_parts](../database/principal/transmissao/stream_quality_report_parts.md) (uma por pessoa e papel)
- **Sai:** 202 `{accepted}`; o caso de chamada presa também soma no contador de monitoramento e vai ao log do backend, mesmo além do limite de e-mails
- **Dá errado quando:** corpo acima do limite → 413; dados inválidos → 400 com o motivo; sem acesso à chamada → 404; mais de 10 envios em 10 minutos → 429; falha de rede → só um aviso no console, nada para a pessoa
- <details><summary>Código</summary>

  `frontend/app/room-client.tsx:3337-3372` · `backend/Endpoints/QualityReportEndpoints.cs:17-43` · regras `QualityReportRules.Validate`/`AcceptPart` em `backend/Domain/QualityReportRules.cs:41-63` · `AppDatabase.SaveQualityReportPartAsync` em `backend/Data/Database.QualityReports.cs:10-62`
  </details>

### 4. Decidir o que sai (varredura a cada minuto)

Uma tarefa do backend roda a cada minuto, sob uma trava no banco para só uma réplica agir por vez. Um relatório está **pronto** quando os dois lados chegaram, ou quando só um chegou e já se passaram 4 minutos; o de chamada presa está pronto assim que chega. Prontos saem do mais antigo para o mais novo, até **5 e-mails em 24 horas** para transmissão (os dois primeiros casos somados) e outros **5** para chamada presa. O que passar do limite é descartado com o motivo "limite diário".

- **Lê:** [stream_quality_reports](../database/principal/transmissao/stream_quality_reports.md) (pendentes e enviados nas últimas 24 h), [stream_quality_report_parts](../database/principal/transmissao/stream_quality_report_parts.md), [users](../database/principal/contas/users.md) (nomes)
- **Grava:** `emailed_at` e `attempts` (vai sair) ou `skipped_reason = 'limite diário'`
- **Dá errado quando:** e-mail não configurado (`RESEND_API_KEY`, `EMAIL_FROM` e `QUALITY_REPORT_EMAIL` ou `BUG_REPORT_EMAIL`) → nada é reivindicado; os relatórios esperam no banco sem gastar o limite
- <details><summary>Código</summary>

  `backend/Services/QualityReportService.cs:11-38` · `AppDatabase.ClaimQualityReportsAsync` em `backend/Data/Database.QualityReports.cs:66-135` · `QualityReportRules.Plan` em `backend/Domain/QualityReportRules.cs:65-82`
  </details>

### 5. Enviar o e-mail

O e-mail vai ao dono pelo Resend: assunto com quem transmitia (ou quem ficou presa) e a hora, um resumo de cada lado em HTML e um anexo `.jsonl` por parte com as linhas de estatística. Se o envio falha, o relatório volta à fila sem contar no limite; depois de 3 tentativas, desiste com o motivo "falha no envio".

- **Sai:** e-mail com anexos · **Grava (falha):** `emailed_at` limpo, ou `skipped_reason = 'falha no envio'`
- <details><summary>Código</summary>

  `QualityReportRules.ComposeEmail`/`ComposeConnectionEmail` em `backend/Domain/QualityReportRules.cs:84-112` · `EmailSender.SendQualityReportAsync` em `backend/Integrations/EmailSender.cs:116` · `AppDatabase.ReleaseQualityReportAsync` em `backend/Data/Database.QualityReports.cs:138-145`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Só um lado envia (o outro desligou a opção ou saiu) | Depois de 4 minutos o e-mail sai só com esse lado |
| A mesma transmissão trava de novo | Não gera segundo e-mail: o relatório daquela transmissão já foi enviado |
| Sexto relatório de transmissão em 24 h | Descartado com "limite diário" e um aviso no log do backend |
| Resend fora do ar | Até 3 tentativas, uma por varredura; depois "falha no envio" |
| Tela parada, sem rede ruim | Não é problema; nada é enviado |

## Efeitos colaterais

Grava `stream_quality_reports` e `stream_quality_report_parts` (o log fica guardado no banco depois do envio); envia e-mail pelo Resend; mensagens `quality_report_request` no canal P2P; contador `ConnectionReport` das métricas de sinalização no caso de chamada presa. É a **única exceção** à regra "sem analytics" do projeto, decidida pelo dono em 2026-11-11 ([ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md); ver [decisão](../decisions/relatorio-automatico-como-unica-telemetria.md)).

## Perguntas em aberto

- Os logs ficam em `stream_quality_report_parts` sem prazo de remoção; o ADR 0006 diz que "a limpeza fica para quando o volume pedir". Não há hoje um volume ou prazo definido para começar essa limpeza.
- O aviso à pessoa é só o toast depois do envio (confirmado no ADR 0006); não há aviso antes de começar a gravar. É suficiente para o "com aviso" da regra?

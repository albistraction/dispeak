---
type: decision
id: relatorio-automatico-como-unica-telemetria
title: O relatório automático de problema é a única telemetria permitida
date: 2026-11-11
status: aceita
cards: []
---
# O relatório automático de problema é a única telemetria permitida

## Contexto

O Dispeak promete não ter analytics nem rastreio de uso. Mas uma transmissão de tela que engasga só se explica olhando as estatísticas de rede dos **dois lados ao mesmo tempo**: de quem assiste e de quem transmite. Esse registro existia só no painel de depuração e só chegava ao dono se alguém lembrasse de clicar em "Copiar log" na hora do problema, o que quase nunca acontecia. O caso que motivou foi de 2026-11-11: uma tela a 0–10 quadros por segundo, com muita perda, e nenhum registro de quem transmitia.

## Decisão

Uma exceção estreita à regra "sem telemetria" (decisão do dono, [ADR 0006](https://github.com/albistraction/dispeak/blob/main/docs/adr/0006-relatorio-automatico-de-qualidade.md)):

- **Quando:** só com problema **sustentado** e real.
  - Transmissão ruim: 20 s de problema em 30 s.
  - Desde 2026-11-12: clicou em "Assistir" e a tela nunca abriu.
  - Desde 2026-12-02: chamada presa reconectando por 45 s ou mais.
- **O quê:** só estados e números da conexão. **Nunca** imagem, som, IP, candidato ICE, SDP ou token.
- **Quem sabe:** todos são avisados por um toast, e a coleta é ligada por padrão, com opção de desligar em Configurações → Voz e vídeo. Quem desliga não coleta nem responde a pedidos.
- **Para onde:** só o e-mail do dono.
- **Quanto:** no máximo 5 e-mails por dia para transmissão (ruim ou que não abriu, limite compartilhado) e 5 por dia para chamada presa.

O fluxo está em [relatório automático de qualidade](../flows/relatorio-automatico-de-qualidade.md).

## Por quê

| Alternativa | Por que não |
|---|---|
| Não mudar | Os casos reais continuavam sem o lado de quem transmite, e o problema não se resolvia |
| Telemetria contínua (toda chamada, todo segundo) | Exatamente o que a regra proíbe: volume, custo e dado de uso de todo mundo o tempo todo |
| Relatório só no problema, com aviso e opt-out (escolhida) | Dá o diagnóstico dos dois lados sem rastrear o uso normal |

## Consequências

- A promessa pública "não há analytics" continua valendo: não há rastreio de uso, só um diagnóstico técnico pontual.
- O e-mail identifica quem transmitia e quem assistia (nome e id), porque é preciso cruzar os dois lados.
- Os registros ficam guardados no banco ([stream_quality_reports](../database/principal/transmissao/stream_quality_reports.md), [stream_quality_report_parts](../database/principal/transmissao/stream_quality_report_parts.md)) sem prazo de limpeza; a limpeza ficou "para quando o volume pedir".
- Qualquer outra coleta automática precisa de uma nova decisão explícita do dono.

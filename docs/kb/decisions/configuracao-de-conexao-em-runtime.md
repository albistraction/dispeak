---
type: decision
id: configuracao-de-conexao-em-runtime
title: Endereços de conexão resolvidos na hora, nunca gravados no frontend
date: 2026-11-01
status: aceita
cards: []
---
# Endereços de conexão resolvidos na hora, nunca gravados no frontend

## Contexto

O endereço do backend era gravado no código do frontend no momento da compilação. Trocar de backend, criar um ambiente novo ou esquecer a variável no build exigia recompilar, e a falha era silenciosa: a página passava a apontar para `localhost`. A política de segurança da página repetia à mão os domínios do backend, e o servidor STUN estava fixo no frontend. Tudo isso contrariava a regra "nenhum parâmetro de conexão fixo no frontend".

## Decisão

([ADR 0002](https://github.com/albistraction/dispeak/blob/main/docs/adr/0002-configuracao-de-conexao-em-runtime.md), 2026-11-01)

- O servidor do frontend lê a variável `API_URL` (e `MEDIA_CDN_URL`) **a cada requisição** e a entrega ao navegador numa etiqueta `<meta name="dispeak-config">`. O navegador só a lê na hora de usar.
- O app desktop busca o mesmo conteúdo em `/__dispeak/config`.
- A permissão de WebSocket na política de segurança é calculada da mesma `API_URL`.
- STUN, TURN e ingressos vêm do backend na hora de usar.

O fluxo está em [abrir o app](../flows/abrir-o-app.md).

## Por quê

| Alternativa | Por que não |
|---|---|
| Não mudar | Rebuild por ambiente e domínio duplicado na política de segurança |
| Serviço de configuração externo | Mais um serviço para operar, e o frontend ainda precisaria de um endereço fixo para chegar nele |
| Injeção na hora pelo servidor do frontend (escolhida) | Usa o que já existia: o layout já era montado a cada requisição |

## Consequências

- Trocar de backend é só reiniciar o serviço do frontend com outra variável.
- Não se cria variável `NEXT_PUBLIC_*` nem constante de conexão avaliada ao carregar o código (regra do projeto). As variáveis antigas ainda valem como reserva temporária.
- Uma origem de terceiro nova (fora do backend) continua precisando entrar à mão na política de segurança.

---
type: flow
id: enviar-arquivo-ao-r2
title: Enviar arquivo ao R2 (anexo, avatar, banner, figurinha)
module: midia
entrypoints: ["anexar, colar ou arrastar arquivo no chat", "gravar nota de voz", "trocar avatar, banner ou ícone do servidor", "salvar figurinha", "POST /api/media/upload", "POST /api/media/import"]
tables: []
confidence: alta
---
# Enviar arquivo ao R2 (anexo, avatar, banner, figurinha)

## Em uma frase

Todo arquivo que uma pessoa publica (imagem, nota de voz, texto longo, avatar, banner, ícone, figurinha) é conferido pelo conteúdo, guardado no Cloudflare R2 e devolvido como um endereço público que as mensagens e perfis passam a usar.

**Entrada:** o arquivo, ou o endereço HTTPS de uma imagem externa · **Saída:** URL pública no CDN, tipo e tamanho
**Dispara por:** qualquer tela que anexa ou troca imagem, e a gravação de nota de voz

## Visão geral

```mermaid
sequenceDiagram
  actor Pessoa
  participant App
  participant API
  participant Origem as Site externo
  participant R2 as Cloudflare R2
  Pessoa->>App: escolhe, cola ou arrasta arquivo
  App->>API: POST /api/media/upload
  API->>API: identifica o tipo pelos bytes
  API->>R2: grava concord/{usuário}/{ano}/{mês}/{id}.{ext}
  API-->>App: URL pública
  alt imagem de outro site
    App->>API: POST /api/media/import (URL)
    API->>Origem: baixa (só HTTPS, nunca rede interna)
    API->>R2: grava
  end
  App->>API: usa a URL (mensagem, perfil, figurinha)
```

## Linha do tempo

### 1. Receber o arquivo

Só pessoas logadas enviam. O limite é de 20 envios por minuto. Se o R2 não estiver configurado no backend, nada é aceito.

- **Entra:** arquivo (formulário) · **Dá errado quando:** sem login → 401; R2 não configurado → 503 "Armazenamento R2 ainda não configurado no backend."; excesso de envios → 429
- <details><summary>Código</summary>

  `backend/Endpoints/MediaEndpoints.cs:113-122` · limite "media-upload" em `backend/Configuration/ServiceRegistration.cs:110-112`
  </details>

### 2. Conferir pelo conteúdo

O tipo é decidido pelos primeiros bytes do arquivo, nunca pelo nome nem pelo tipo que o navegador declara: PNG, JPEG, GIF, WebP, AVIF (imagens), WebM e Ogg (áudio da nota de voz), até 8 MB. O que não for nenhum desses só passa como **texto** se for UTF-8 válido, sem byte nulo e com até 1 MB, o caso do `mensagem.txt`.

- **Dá errado quando:** tipo não reconhecido, vazio ou grande demais → 400 "Arquivo inválido. Use imagem ou áudio WebM/Ogg com até 8 MB, ou texto .txt com até 1 MB."
- <details><summary>Código</summary>

  `CloudflareR2Service.UploadAsync`/`Detect` em `backend/Integrations/CloudflareR2Service.cs:37-82` · texto em `backend/Domain/ChatAttachmentRules.cs:17-25`
  </details>

### 3. Gravar no R2

O arquivo vai para o bucket com um nome novo e imprevisível, organizado por pessoa e mês, e com cache de um ano (o arquivo nunca muda). Texto é gravado para **baixar** como `mensagem.txt`, nunca abrir como página, para que um HTML colado não vire página no domínio do CDN.

- **Grava:** objeto no R2 (nenhuma tabela) · **Sai:** `{url, contentType, size}`
- <details><summary>Código</summary>

  `backend/Integrations/CloudflareR2Service.cs:50-72`
  </details>

### 4. Importar imagem de outro site (alternativo)

Para guardar uma imagem que está em outro endereço (por exemplo, salvar como figurinha), o backend baixa a imagem e a grava no R2 do mesmo jeito. Só baixa de HTTPS e recusa endereços que apontem para a rede interna, para ninguém usar o backend para espiar a infraestrutura.

- **Entra:** URL HTTPS · **Sai:** URL no R2
- **Dá errado quando:** URL inválida, rede interna ou arquivo grande demais → 400 "Não foi possível importar essa imagem HTTPS."; não é imagem → 400
- <details><summary>Código</summary>

  `backend/Endpoints/MediaEndpoints.cs:124-135` · `MediaProxyService.DownloadAsync` em `backend/Integrations/MediaProxyService.cs`
  </details>

### 5. Usar a URL

A URL devolvida entra numa [mensagem](enviar-mensagem.md), no perfil, no servidor ou numa figurinha. No chat, o upload acontece assim que o arquivo entra na fila, antes de a pessoa clicar em enviar.

- <details><summary>Código</summary>

  `frontend/app/room-client.tsx:7350-7374`
  </details>

## Caminhos alternativos e erros

| Situação | O que acontece |
|---|---|
| Arquivo com extensão trocada (ex.: `.png` que é outra coisa) | Recusado: vale o conteúdo, não o nome |
| Pessoa anexa e desiste de enviar | O arquivo já está no R2 e fica lá sem uso |
| R2 sem configuração | 503; o resto do app funciona sem anexos |

## Efeitos colaterais

Grava objetos no bucket do R2; nenhuma tabela é gravada neste fluxo (a URL só vai ao banco quando usada numa mensagem, perfil, servidor ou figurinha). Respeita a regra de que só mídia **publicada** passa pelo backend ([ADR 0001](https://github.com/albistraction/dispeak/blob/main/docs/adr/0001-audio-fora-da-chamada.md)).

## Perguntas em aberto

- Arquivos enviados e não usados (anexo removido antes de enviar, avatar trocado) ficam no R2 para sempre? Não achei limpeza em `CloudflareR2Service.cs` nem rotina de remoção; pode haver regra de ciclo de vida no próprio bucket, fora do repositório.
- Mensagem nunca é apagada pela aplicação, então o anexo de uma mensagem também não. Se uma conta for apagada, os arquivos dela continuam no R2.

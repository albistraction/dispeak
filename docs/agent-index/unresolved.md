# Dúvidas reais, inconsistências e código morto

Só itens encontrados por leitura direta do código durante a construção
deste índice (2026-09-04) — nada especulativo. Cada item diz o que foi
confirmado e o que **não** foi possível confirmar.

## Divergência confirmada entre código e documentação antiga

**`.claude/docs/arquitetura.md`** descreve o fluxo de sinalização de voz
como `POST /api/voice/{channelId}/signal-ticket` + `GET
/ws/voice/{channelId}`. **Confirmado por grep em todo `app/`**: o frontend
não chama nenhuma dessas três rotas
(`/api/voice/{channelId}/signal-ticket`, `/api/voice/{channelId}/ice-servers`,
`/ws/voice/{channelId}`) — ele usa exclusivamente
`/api/calls/{roomId}/signal-ticket`, `/api/calls/{roomId}/ice-servers` e
`/ws/calls/{roomId}`, tanto para voz de canal quanto para chamada privada.
As três rotas `/api/voice/.../signal-ticket|ice-servers` e `/ws/voice/...`
continuam definidas em `backend/Program.cs:140-166` — **hipótese não
confirmada**: código morto deixado de uma versão anterior, antes de unificar
voz de canal e chamada privada sob o mesmo mecanismo `/calls/`. Não foi
possível confirmar se algum outro consumidor (app mobile, script,
integração externa) ainda usa essas rotas — recomenda-se confirmação humana
antes de removê-las. `arquitetura.md` precisa ser corrigido para não
propagar a informação desatualizada.

## Backend

1. **`PublicUser()` expõe `email`** também em `/api/profiles/{userId}`
   (perfil de outra pessoa), não só em `/api/profile` (o próprio) — mesmo
   shape para os dois casos, sem campo "perfil público" reduzido. Pode ser
   intencional (app fechado, convite por admin) ou descuido de privacidade
   — não dá para confirmar só pela leitura do código.
2. **`sessions` nunca é limpa** por job de fundo — linha expirada só para
   de autenticar (`WHERE expires_at > now()` na leitura), não é removida.
   Acúmulo de lixo sem TTL/cron.
3. **`private_calls` com `status:"ringing"` expira só sob demanda**
   (`UPDATE` lazy dentro de `GetActivePrivateCallAsync`, `>60s`) — se
   ninguém chamar esse endpoint, uma linha "tocando" fica pendurada
   indefinidamente. Não afeta funcionalidade, só higiene de dados.
4. **`server_invites` não tem campo de uso único** (`used_at`/`used_by`
   como em `approval_tokens`) — token só expira por tempo (7 dias), pode
   ser reusado por múltiplas pessoas até expirar. Não confirmado se é
   intencional (convite "de sala", reusável por design) ou lacuna.
5. **Rate limiting é só por IP**, nunca por usuário autenticado —
   múltiplos usuários atrás do mesmo NAT/proxy compartilham o mesmo balde
   (`auth`, `turn`, `media-search`, `user-search`).
6. **`POST /api/media/upload` não tem `RequireRateLimiting`**, enquanto
   `media-search` (busca de GIF/YouTube) tem — possível assimetria não
   intencional, já que upload é potencialmente mais caro (I/O com R2).
7. Timeouts HTTP diferentes entre `MediaProxyService`,
   `GiphyGifService`/`YouTubeSearchService` e `CloudflareTurnService` (8s,
   8s/6s, respectivamente conforme leitura) — sem problema funcional
   aparente, só não há um padrão único documentado no código.
8. **Nenhum mecanismo de revogação de sessão em massa** (tipo "sair de
   todos os dispositivos") existe hoje.
9. **Não confirmado**: se `POST /api/voice/{channelId}/presence` limpa
   implicitamente a presença de um canal anterior ao trocar de sala
   pública para pública (só a transição público→privado chama
   `DELETE /api/voice/presence` explicitamente no cliente). Precisaria
   ler `Database.cs`/`Database.Communities.cs` com esse foco específico
   para confirmar o comportamento do lado do banco.

## Frontend

10. **`screen_state{active:false}`** é tratado como "fallback legado" no
    próprio comentário do código (`room-client.tsx`) — não confirmado se o
    backend ou algum cliente antigo ainda emite isso sem `media_state`;
    candidato a código morto, mas não confirmado com certeza.
11. **Inconsistência de texto**: o valor de enum `"invisible"` aparece como
    "Aparecer offline" em `PRESENCE_LABELS` mas como "Invisível" no menu de
    status — mesmo valor, dois rótulos diferentes em lugares distintos da
    UI de `workspace-client.tsx`.
12. O corpo JSX de renderização de `app/room-client.tsx` (apresentação
    pura, ~linhas 2637-2855) não foi varrido linha a linha nesta auditoria
    — símbolos e fluxos de dados foram todos confirmados, mas nomes exatos
    de classe CSS em trechos muito específicos do JSX podem exigir leitura
    direta do arquivo.

## Módulos de apoio, build e testes

13. **`app/chatgpt-auth.ts`**: confirmado morto — nenhum import real em
    código ativo (só citado em documentação como resíduo). Seguro remover,
    mas é decisão própria, fora do escopo desta tarefa de documentação.
14. **`build/sites-vite-plugin.ts` e `.openai/hosting.json`**: existem e
    são importados por `vite.config.ts`, mas não estão listados em nenhuma
    documentação do projeto (nem como resíduo, nem como parte ativa
    necessária). Não confirmado se são necessários para o build funcionar
    ou se são resíduo do mesmo template que gerou `chatgpt-auth.ts`/`db/`/
    `drizzle/`. **Precisa confirmação humana** antes de qualquer afirmação
    categórica sobre eles.
15. **`tests/media-url.test.mjs`** usa uma técnica de import diferente de
    todos os outros testes (`esbuild.transform` + `data:` URL) em vez de
    importar o `.ts` direto como os demais fazem pós-`npm run build`. Motivo
    não documentado em comentário algum do arquivo — pode ser um teste mais
    antigo não migrado ao padrão atual, ou uma necessidade real. Não
    confirmado.
16. **`app/globals.css`** redefine a mesma classe (`.retro-player`,
    `.stream-statusbar`, `.account-page`, `.account-form`,
    `.player-controlbar`, `.player-watermark`, `.own-profile-popover`,
    `.channel-heading`, `.voice-dock-status`, `.green-dot`, `.retro-toast`
    etc.) em múltiplos blocos ao longo do arquivo — aparenta ser
    sobreposição intencional por breakpoint responsivo e pelas duas
    passadas de modernização visual (ver `design-system.md`), mas não foi
    possível confirmar 100% que não há alguma regra morta/nunca alcançada
    por especificidade CSS. Recomenda-se revisão humana antes de qualquer
    refactor extenso do CSS.
17. O tipo `Env` em `worker/index.ts` ainda declara `DB: D1Database`
    (binding do template `vinext-starter` original) mesmo o Postgres sendo
    o único banco real, acessado só pelo backend .NET — coerente com
    `db/`/`drizzle/` serem resíduo, mas o tipo em `worker/index.ts` não foi
    limpo dessa referência. Confirmado que não é usado (`env.DB` não
    aparece referenciado no handler), mas a limpeza em si é decisão à
    parte.

## 36 falhas pré-existentes em `tests/rendered-html.test.mjs` (débito de modernização visual, fora do escopo de confiabilidade WebRTC)

Confirmado por `git stash -u` antes/depois de duas rodadas de trabalho de
confiabilidade de voz/tela/sinalização (2026-09-12/13): a suíte
`tests/rendered-html.test.mjs` tinha exatamente 36 falhas antes de qualquer
mudança desta área, e continua com as mesmas 36 falhas (mesmos nomes de
teste) depois — nenhuma delas foi introduzida nem corrigida por este
trabalho. Amostrado (`preserva a foto do perfil pessoal perfeitamente
circular`): a asserção trava um seletor CSS antigo
(`.own-profile-identity>.presence-avatar>.profile-avatar` com `width:68px`
em `app/globals.css`) de uma arquitetura de estilo que o próprio projeto
substituiu deliberadamente — `CLAUDE.md`/`convencoes.md` documentam que
desde 2026-09-10 o padrão é Tailwind direto no JSX, não mais classes
semânticas num stylesheet. Isso é consistente com a descrição do próprio
pedido de trabalho: "testes antigos de HTML/CSS falhando após a
modernização".

**Por que não foram corrigidas nesta rodada**: são ~36 testes de UI/design
(chat, emoji picker, avatar de perfil, lista de amigos, busca do YouTube,
painel de admin etc.) inteiramente ortogonais ao tema desta tarefa
(confiabilidade de voz/tela/sinalização WebRTC). Corrigir cada uma
corretamente — não só trocar a regex para passar, mas confirmar que o
comportamento Tailwind atual realmente entrega a mesma garantia visual —
exige a auditoria de "Governança visual permanente" descrita em
`AGENTS.md`/`design-system.md` (inspecionar a tela afetada inteira, nos dois
temas, em navegador e WebView2) para cada uma, tela por tela. Fazer isso às
pressas junto de uma tarefa de confiabilidade de rede arrisca tanto uma
correção de teste malfeita (regex nova que não prova mais nada) quanto uma
regressão visual não percebida por falta da auditoria completa.
**Recomendação**: tratar como uma tarefa própria, dedicada, seguindo o
processo de governança visual do zero para cada tela afetada.

## Decisão de arquitetura pendente: backplane distribuído para múltiplas réplicas

Trabalho de confiabilidade de sinalização (2026-09-12, ver
[realtime.md](realtime.md) — retomada de sessão/linger, drenagem graciosa)
deixou o backend robusto para **uma única réplica**: graceful shutdown avisa
e drena antes de fechar sockets, e uma queda de sinalização de até ~15s não
derruba a malha WebRTC dos outros participantes.

**O que foi deliberadamente não implementado**: um backplane compartilhado
(Redis é o candidato óbvio — já é o padrão do ecossistema .NET/ASP.NET Core
para isso) que permitiria múltiplas réplicas do backend atrás de um
balanceador sem sticky sessions. Sem isso, hoje:

- Sinalização, presença "quente" (`VoiceSignalingRegistry`) e digitação
  (`ChatTypingRegistry`) só funcionam entre clientes conectados **à mesma
  réplica** — silenciosamente, sem erro visível (ver "Possíveis condições de
  corrida" em `realtime.md`).
- A retomada de sessão (`resumeSessionId`) só funciona se a reconexão cair de
  volta na réplica que segurava a vaga adormecida.

**Por que não foi implementado nesta rodada**: exigiria decidir (a) formato
de chave/expiração no Redis para tickets/vagas adormecidas/presença "quente",
(b) uma nova variável de ambiente (`REDIS_URL` ou similar) e o custo de
operar um Redis gerenciado no Railway, e (c) uma estratégia de pub/sub entre
réplicas para rotear `offer`/`answer`/`ice_candidate` de um cliente conectado
numa réplica para o par conectado em outra — nada disso muda o princípio de
"o backend nunca vê mídia" (só a sinalização opaca trafegaria pelo Redis),
mas é uma mudança de infraestrutura com custo e superfície de operação reais
que não deveria ser decidida unilateralmente pelo agente. **Recomendação**:
se/quando o grupo de amigos crescer a ponto de precisar de múltiplas réplicas
(hoje o projeto assume "grupo pequeno", ver `CLAUDE.md`), revisitar esta
decisão explicitamente com o usuário antes de implementar — não simular
escalabilidade distribuída mantendo metade do estado em memória.

## Como resolver estes itens

Cada um exige confirmação humana ou uma decisão de produto — nenhum foi
"resolvido" por suposição neste índice, propositalmente. Ao investigar e
confirmar um item, mova-o deste arquivo para o documento correspondente
(`api.md`, `database.md`, `realtime.md`, etc.) e atualize `index.json`.

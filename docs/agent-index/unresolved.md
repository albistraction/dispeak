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

1. ~~`PublicUser()` expõe `email` também em `/api/profiles/{userId}`~~ —
   **resolvido em 2026-10-15**: era mesmo um descuido, não intencional.
   `GET /api/profiles/{userId}` passou a usar `PublicProfile()` (novo
   helper, mesmo shape sem `email`); `PublicUser()` (com email) continua só
   para rotas "sobre mim mesmo" (login, `/api/profile`, `/api/admin/pending`
   — admin precisa ver o email pra aprovar cadastro).
2. ~~`sessions` nunca é limpa` por job de fundo~~ — **resolvido em
   2026-10-15**: `backend/SessionCleanupService.cs` (`BackgroundService`,
   roda de hora em hora) apaga `WHERE expires_at < now()`. Também ganhou
   "sair de todos os dispositivos" (`POST /api/auth/logout-all`,
   `AppDatabase.DeleteAllSessionsForUserAsync`) — recurso de segurança que
   também faltava, era o item 8 abaixo.
3. ~~`private_calls` com `status:"ringing"` expira só sob demanda~~ —
   **resolvido em 2026-09-14** (migração do polling de workspace para
   WebSocket): `POST /api/direct/{conversationId}/calls` agora agenda um
   `Task.Delay(61s)` por chamada criada que chama
   `AppDatabase.ExpireRingingCallIfStaleAsync` e empurra `call_changed` se
   expirar — ver `.claude/docs/arquitetura.md#hub-de-tempo-real-de-workspace-sessão-de-usuário`.
   `GetActivePrivateCallAsync` continua com seu próprio `UPDATE` lazy como
   segunda linha de defesa (ex.: réplica que criou a chamada caiu antes do
   delay disparar), mas deixou de ser o único mecanismo.
4. **`server_invites` não tem campo de uso único** (`used_at`/`used_by`
   como em `approval_tokens`) — token só expira por tempo (7 dias), pode
   ser reusado por múltiplas pessoas até expirar. Não confirmado se é
   intencional (convite "de sala", reusável por design) ou lacuna.
5. **Rate limiting é só por IP**, nunca por usuário autenticado —
   múltiplos usuários atrás do mesmo NAT/proxy compartilham o mesmo balde
   (`auth`, `turn`, `media-search`, `user-search`).
6. ~~`POST /api/media/upload` não tem `RequireRateLimiting`~~ — **resolvido
   em 2026-10-15**: era mesmo assimetria não intencional. Nova política
   `media-upload` (20/min/IP, mais apertada que `media-search`), aplicada
   em `/api/media/upload` e também em `/api/media/import` (que não tinha
   rate limit NENHUM, achado durante a correção — mesma categoria de risco).
7. Timeouts HTTP diferentes entre `MediaProxyService`,
   `GiphyGifService`/`YouTubeSearchService` e `CloudflareTurnService` (8s,
   8s/6s, respectivamente conforme leitura) — sem problema funcional
   aparente, só não há um padrão único documentado no código.
8. ~~Nenhum mecanismo de revogação de sessão em massa~~ — **resolvido em
   2026-10-15**: `POST /api/auth/logout-all` (botão "Sair de todos os
   dispositivos" em Configurações → Perfil, confirmação de 2 cliques)
   apaga toda sessão do usuário, inclusive a atual.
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

**Reconfirmado em 2026-09-14** (migração do polling de workspace para
WebSocket, `backend/WorkspaceRealtime.cs`): comparação `npm test` antes
(`app/workspace-client.tsx`/`tests/rendered-html.test.mjs` restaurados para
`HEAD` temporariamente) e depois da mudança — **os mesmos 36 testes** (mesmos
nomes) falham nos dois casos; nenhum foi introduzido nem corrigido por este
trabalho. A suíte foi de 167 para 168 testes (uma asserção nova dedicada ao
hub), todos os outros 132 continuam passando.

## Validação pendente do backplane distribuído (2026-09-13)

`IVoiceRealtimeBackplane` agora cobre relay, roster/presença de voz, tickets
de uso único, lease/heartbeat, claim e transferência de sessão entre
réplicas, fechamento de sala e snapshot sincronizado. As transições usam
compare-and-set por instância e geração; uma limpeza antiga não pode apagar a
sessão retomada. Sticky sessions deixaram de ser requisito de correção.

O que ainda precisa ser confirmado antes de escalar produção:

- **Redis/Valkey real**: os testes normais cobrem duas registries sobre o
  store em memória e o parsing de `redis://`/`rediss://`, mas o teste de
  integração real é pulado explicitamente. Rode com `REDIS_URL_TEST` para
  exercitar conexão; ainda convém um ensaio multi-processo que cubra Pub/Sub,
  scripts Lua, TTL e failover do provedor.
- **Railway durante deploy/escala**: validar que o proxy mantém WebSocket e
  permite a reconexão cair em outra réplica durante os 75s de linger, sem
  `peer_left` falso nem sessão fantasma.
- **Indicador de digitação**: `ChatTypingRegistry` continua local à réplica.
  O roster e a presença usados pela sinalização são globais, mas o texto
  "digitando" pode não aparecer entre usuários atendidos por réplicas
  diferentes.
- **Presença via endpoint REST legado**: `ListPresence` combina sessões
  locais com fallback persistido; consumidores de WebSocket usam o roster
  global. Remover ou distribuir esse caminho legado requer mapear primeiro
  todos os consumidores.

## Pesquisa futura, fora de escopo deliberadamente (2026-10-14)

**Remoção de outra voz ao fundo** ("Background Voice Removal"/BVC da Krisp,
usado pelo Discord Nitro) ficou fora do escopo do aprimoramento de voz no
backend (perfil "Forte", ver
[media-and-webrtc.md](media-and-webrtc.md#aprimoramento-de-voz-no-backend-perfil-forte))
por decisão deliberada, não por esquecimento: não há modelo aberto maduro e
leve equivalente hoje (exigiria separação de fala direcionada/diarização,
bem mais pesado que DeepFilterNet3+Silero VAD). Se isso vier a ser pedido no
futuro, começar com um levantamento de modelos abertos de extração de
locutor-alvo antes de desenhar a integração.

## Como resolver estes itens

Cada um exige confirmação humana ou uma decisão de produto — nenhum foi
"resolvido" por suposição neste índice, propositalmente. Ao investigar e
confirmar um item, mova-o deste arquivo para o documento correspondente
(`api.md`, `database.md`, `realtime.md`, etc.) e atualize `index.json`.

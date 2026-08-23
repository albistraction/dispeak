# Design system — Concord "retrô 2000s"

O visual é intencional: interface de software desktop do início dos anos 2000 —
papel bege, molduras de janela com gradiente cinza, títulos em Georgia serif,
botões com relevo, tudo compacto e denso.

## Regra número 1

**Tailwind está instalado mas praticamente não é usado.** O JSX usa **classes
semânticas** definidas em [`app/globals.css`](../../app/globals.css).

- ❌ `<div className="flex items-center gap-2 rounded-lg bg-white p-4 shadow">`
- ✅ `<div className="control-step">` (e a regra correspondente no CSS)

Antes de criar classe nova, procure uma existente que sirva. Se precisar criar,
adicione ao `globals.css` **no mesmo estilo compacto** (várias declarações por
linha, agrupadas por componente) e **na seção do componente correspondente**.

## Tokens

```css
--page:#cbc7bc   /* fundo da página        */
--paper:#f4f1e8  /* papel do shell         */
--box:#fffdf7    /* caixa clara            */
--border:#999489
--dark:#45423d
--brown:#584b3c
--green:#3f6546  /* ação primária          */
--link:#365b7a   /* links e botões de texto*/
--muted:#726e66
--danger:#8a302b
```

Tipografia: corpo `13px Arial/Helvetica`; títulos e marca em `Georgia, serif`;
campos técnicos (SDP, tokens) em `"Courier New", monospace`.
`color-scheme: light` — **o app é light-only por design. Não adicione dark mode.**

## Catálogo de componentes

### Estrutura
| Classe | Uso |
|---|---|
| `.retro-shell` | Casca de 1060 px centralizada com bordas laterais e sombra |
| `.retro-header` / `.chat-toolbar` | Barra superior escura de 66 px com `.retro-brand` e `.protocol-line` |
| `.retro-grid` | Grid principal `1fr / 335px` (conteúdo + chat) |
| `.community-shell` / `.community-layout` | Casca da comunidade, grid `230px / 1fr` |
| `.community-account` | Faixa de conta de 31 px no topo |
| `.window-title` | **Barra de título de janela** — o motivo visual mais reutilizado |

### Navegação
`.channel-list`, `.channel-server-title`, `.server-switcher`, `.channel-heading`,
`.voice-tree-item`, `.voice-tree-members`, `.voice-dock`, `.online-dot`, `.no-server`.

Sala ativa recebe `.active`; sala de voz em que você está recebe também `.joined`.

### Transmissão
`.broadcast-panel`, `.retro-player`, `.retro-video` (+`.active`), `.stream-spec`,
`.ascii-empty`, `.old-camera`, `.share-source`, `.share-options`, `.stop-button`.

### Chat
`.chat-terminal` / `.primary-chat`, `.chat-log`, `.empty-chat`, `.retro-chat-form`.
Mensagem própria = `<article className="mine">`, alheia = `"theirs"`.

### Voz
`.peer-list`, `.peer-avatar`, `.mic-meter`, `.peer-mic-meter`,
`.voice-members-title`, `.connection-state` (+ `.waiting|.connecting|.connected|.failed`).

### Conta
`.account-page`, `.account-card`, `.account-body`, `.account-form`,
`.account-primary`, `.account-switch`, `.account-bar`, `.form-error`,
`.admin-panel`, `.approval-row`.

### Sobreposições
`.retro-modal` (grid centralizado sobre fundo `rgba(35,32,27,.68)`),
`.classic-dialog`, `.share-dialog`, `.pairing-dialog`, `.modal-body`,
`.pause-symbol`, `.vote-meter`, `.retro-toast`.

## Padrões de composição

**Modal** — sempre esta forma:
```jsx
<div className="retro-modal">
  <section>
    <div className="window-title"><span>Título</span><button onClick={close}>Fechar</button></div>
    <div className="modal-body">…</div>   {/* ou <form className="classic-dialog"> */}
  </section>
</div>
```

**Botões** — três níveis:
- primário/confirmação: `className="account-primary"` (verde, relevo)
- secundário: `.plain-button` ou botão dentro de `.chat-toolbar-actions` (cinza)
- destrutivo/parar: `className="stop-button"` (vermelho)
- link: botão sem borda com `color:var(--link)` e sublinhado

**Aviso efêmero** — `{notice && <div className="retro-toast">{notice}</div>}`, com o
`useEffect` de 4200 ms que já existe.

## Responsivo

Breakpoints em uso: **1050px** (encolhe sidebar, empilha grid), **900px**
(remove casca, chat vira bloco), **720px** (layout da comunidade vira fluxo,
toolbar quebra), **600px** (compacta header e player).
Há um bloco `prefers-reduced-motion: reduce` que zera transições — respeite-o.

## Checklist para UI nova

- [ ] Reusei classes existentes antes de criar novas?
- [ ] Se criei classe, ela entrou no `globals.css` na seção certa e no estilo compacto?
- [ ] Nenhuma classe utilitária Tailwind vazou para o JSX?
- [ ] Textos em pt-BR?
- [ ] Funciona a 720px e a 600px?
- [ ] `<label htmlFor>` em todo campo, `aria-label` em mídia, `title` em botão desabilitado?
- [ ] Nenhuma cor hard-coded que deveria ser token?

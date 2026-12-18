"use client";

import { useState } from "react";
import { RiCheckFill, RiComputerFill, RiFileCopyFill, RiMoonFill, RiPlayFill, RiRestartFill, RiSunFill } from "@remixicon/react";
import { Button, IconButton } from "../ui";
import { playUiSound, primeUiSounds, type UiSound } from "../ui-sounds";
import { BUILT_IN_SHORTCUTS, CHAT_FONT_SIZES, KEYBOARD_SHORTCUTS, MESSAGE_GROUP_SPACINGS, UI_SOUND_SECTIONS, UI_SOUND_TOGGLES, convertEmoticons, formatClockTime, resetAppPreferences, updateAppPreferences, type AppPreferences, type StickerAnimation, type ThemeChoice, type UiSoundToggle } from "./app-preferences";
import { Keycap, SETTINGS_FIELD_LABEL, SETTINGS_HINT, SettingsBlock, SettingsChoice, SettingsStepSlider, SettingsSwitchRow } from "./settings-layer";
import { readNotificationPermission, showSystemNotification, type NotificationPermissionState } from "./system-notifications";
import { useAppPreferences } from "./use-app-preferences";

/* Seções das configurações do aplicativo (Aparência, Acessibilidade, Mensagens e mídia, Notificações, Privacidade,
   Atalhos de teclado, Avançado). Cada opção grava na hora em app-preferences.ts e quem consome (chat, sons,
   notificações, atalhos) reage pela mesma assinatura; não há botão de salvar. */
const set = (patch: Partial<AppPreferences>) => updateAppPreferences(patch);

const THEME_OPTIONS: { value: ThemeChoice; label: string; icon: typeof RiSunFill }[] = [
  { value: "light", label: "Claro", icon: RiSunFill },
  { value: "dark", label: "Escuro", icon: RiMoonFill },
  { value: "system", label: "Sistema", icon: RiComputerFill },
];

/* Miniatura de cada tema: blocos de barra lateral/chat com as cores do tema que representam (o "Sistema" mostra os dois). */
function ThemeSwatch({ value }: { value: ThemeChoice }) {
  const half = (dark: boolean) => <span className={`flex h-full flex-1 gap-1 p-1.5 ${dark ? "bg-stone-950" : "bg-stone-200"}`}>
    <span className={`w-3 rounded-sm ${dark ? "bg-stone-800" : "bg-white"}`} />
    <span className={`grid flex-1 content-start gap-1 rounded-sm p-1 ${dark ? "bg-stone-800" : "bg-white"}`}><i className="h-1 w-3/4 rounded-full bg-brand-500" /><i className={`h-1 w-1/2 rounded-full ${dark ? "bg-stone-600" : "bg-stone-300"}`} /></span>
  </span>;
  return <span className="flex h-14 w-full overflow-hidden rounded-md border border-stone-200 dark:border-stone-700" aria-hidden="true">{value === "system" ? <>{half(false)}{half(true)}</> : half(value === "dark")}</span>;
}

/* Prévia de duas mensagens com a fonte, o modo de exibição, o espaçamento e o relógio escolhidos. */
function MessagePreview({ preferences }: { preferences: AppPreferences }) {
  const compact = preferences.messageDisplay === "compact";
  const now = new Date();
  const time = formatClockTime(now, preferences.use24HourClock);
  const textStyle = { fontSize: preferences.chatFontSize, lineHeight: 1.375 };
  const author = (name: string, color: string) => <b className="font-semibold" style={{ color }}>{name}</b>;
  const message = (name: string, color: string, initial: string, lines: string[], first: boolean) => compact
    ? <div style={{ marginTop: first ? 0 : preferences.messageGroupSpacing }}>{lines.map((line, index) => <p key={line} className="flex gap-2 text-stone-800 dark:text-stone-100" style={textStyle}><time className="w-14 shrink-0 pt-0.5 text-right text-xs text-stone-400 dark:text-stone-500">{time}</time><span className="min-w-0">{index === 0 && <>{author(name, color)} </>}{line}</span></p>)}</div>
    : <div className="relative pl-14" style={{ marginTop: first ? 0 : preferences.messageGroupSpacing }}>
      <span className="absolute left-2 top-0.5 grid h-10 w-10 place-items-center rounded-full text-sm font-semibold text-white" style={{ background: color }} aria-hidden="true">{initial}</span>
      <p className="flex items-baseline gap-2" style={textStyle}>{author(name, color)}<time className="text-xs text-stone-400 dark:text-stone-500">{time}</time></p>
      {lines.map((line) => <p key={line} className="text-stone-800 dark:text-stone-100" style={textStyle}>{line}</p>)}
    </div>;
  return <div className="rounded-lg border border-stone-200 bg-white py-3 pr-3 dark:border-stone-700 dark:bg-stone-800" aria-label="Prévia das mensagens" role="img">
    {message("Marina", "#68806e", "M", ["Começa às nove, alguém traz pipoca?", "Eu deixo a sala de voz aberta."], true)}
    {message("Caio", "#8a6f4e", "C", ["Fechado. Chego cinco minutos antes."], false)}
  </div>;
}

export function AppearanceSettings({ themeChoice, onThemeChange }: { themeChoice: ThemeChoice; onThemeChange(choice: ThemeChoice): void }) {
  const preferences = useAppPreferences();
  return <>
    <SettingsBlock title="Tema" description="“Sistema” acompanha o modo claro ou escuro do aparelho. O botão de tema nos cabeçalhos continua alternando entre claro e escuro.">
      <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Tema">
        {THEME_OPTIONS.map((option) => { const Icon = option.icon; const checked = themeChoice === option.value; return <button type="button" role="radio" aria-checked={checked} key={option.value} className={`grid gap-2 rounded-lg border-2 p-2 text-left transition-colors ${checked ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-stone-200 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-white/5"}`} onClick={() => onThemeChange(option.value)}>
          <ThemeSwatch value={option.value} />
          <span className={`flex items-center gap-2 px-0.5 text-sm font-medium ${checked ? "text-brand-800 dark:text-brand-100" : "text-stone-700 dark:text-stone-200"}`}><Icon className="h-4 w-4" />{option.label}{checked && <RiCheckFill className="ml-auto h-4 w-4" aria-hidden="true" />}</span>
        </button>; })}
      </div>
    </SettingsBlock>
    <SettingsBlock title="Mensagens" description="Como as conversas aparecem nas salas de texto e nas mensagens diretas.">
      <MessagePreview preferences={preferences} />
      <SettingsChoice label="Exibição das mensagens" value={preferences.messageDisplay} options={[{ value: "cozy", label: "Confortável" }, { value: "compact", label: "Compacta" }]} onChange={(messageDisplay) => set({ messageDisplay })} hint={preferences.messageDisplay === "compact" ? "Sem avatar, com nome e horário na mesma linha do texto: cabem mais mensagens na tela." : "Avatar, nome e horário acima de cada grupo de mensagens."} />
      <SettingsStepSlider label="Tamanho da fonte do chat" value={preferences.chatFontSize} steps={CHAT_FONT_SIZES} format={(size) => `${size}px`} onChange={(chatFontSize) => set({ chatFontSize })} />
      <SettingsStepSlider label="Espaço entre grupos de mensagens" value={preferences.messageGroupSpacing} steps={MESSAGE_GROUP_SPACINGS} format={(space) => `${space}px`} onChange={(messageGroupSpacing) => set({ messageGroupSpacing })} />
      <SettingsSwitchRow id="pref-clock-24h" label="Relógio de 24 horas" hint={`Horário das mensagens como ${formatClockTime("2026-01-01T21:05:00", true)} em vez de ${formatClockTime("2026-01-01T21:05:00", false)}.`} checked={preferences.use24HourClock} onChange={(use24HourClock) => set({ use24HourClock })} />
    </SettingsBlock>
  </>;
}

const STICKER_OPTIONS: { value: StickerAnimation; label: string }[] = [{ value: "always", label: "Sempre" }, { value: "hover", label: "Ao passar o mouse" }, { value: "never", label: "Nunca" }];

export function AccessibilitySettings() {
  const preferences = useAppPreferences();
  return <>
    <SettingsBlock title="Movimento">
      <SettingsSwitchRow id="pref-reduce-motion" label="Reduzir movimento" hint="Corta animações e transições em todo o Dispeak. Se o sistema já pede movimento reduzido, isso vale de qualquer jeito." checked={preferences.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
    </SettingsBlock>
    <SettingsBlock title="Animações no chat">
      <SettingsSwitchRow id="pref-gif-autoplay" label="Reproduzir GIFs automaticamente" hint="Desligado, o GIF fica parado no primeiro quadro e anima quando você passa o mouse ou foca nele." checked={preferences.gifAutoplay} onChange={(gifAutoplay) => set({ gifAutoplay })} />
      <SettingsChoice label="Animar figurinhas" value={preferences.stickerAnimation} options={STICKER_OPTIONS} onChange={(stickerAnimation) => set({ stickerAnimation })} hint="Vale para figurinhas animadas enviadas no chat." />
    </SettingsBlock>
    <SettingsBlock title="Leitura">
      <SettingsSwitchRow id="pref-underline-links" label="Sublinhar links" hint="Links nas mensagens ficam sempre sublinhados, sem depender só da cor." checked={preferences.underlineLinks} onChange={(underlineLinks) => set({ underlineLinks })} />
    </SettingsBlock>
  </>;
}

export function ChatSettings() {
  const preferences = useAppPreferences();
  return <>
    <SettingsBlock title="Mídia e prévias">
      <SettingsSwitchRow id="pref-inline-media" label="Mostrar imagens, GIFs e figurinhas no chat" hint="Desligado, a mídia vira um link “Abrir imagem” e só carrega se você clicar." checked={preferences.showInlineMedia} onChange={(showInlineMedia) => set({ showInlineMedia })} />
      <SettingsSwitchRow id="pref-embeds" label="Mostrar prévias de convite" hint="O cartão com o servidor e o botão de entrar embaixo de um link de convite." checked={preferences.showEmbeds} onChange={(showEmbeds) => set({ showEmbeds })} />
      <SettingsSwitchRow id="pref-reactions" label="Mostrar reações nas mensagens" hint="Desligado, as reações somem da conversa (as suas continuam salvas)." checked={preferences.showReactions} onChange={(showReactions) => set({ showReactions })} />
    </SettingsBlock>
    <SettingsBlock title="Escrevendo">
      <SettingsSwitchRow id="pref-emoticons" label="Converter emoticons em emoji" hint={`Ao enviar, ${[":)", ":D", "<3"].map((item) => `${item} vira ${convertEmoticons(item)}`).join(", ")}.`} checked={preferences.convertEmoticons} onChange={(convertEmoticons) => set({ convertEmoticons })} />
      <SettingsSwitchRow id="pref-typing-show" label="Mostrar quem está digitando" hint="O aviso “digitando…” acima do campo de mensagem." checked={preferences.showTypingIndicator} onChange={(showTypingIndicator) => set({ showTypingIndicator })} />
    </SettingsBlock>
  </>;
}

const SOUND_LABELS: Record<UiSoundToggle, { label: string; hint: string; sample: UiSound }> = {
  "message": { label: "Mensagem num canal", hint: "Mensagem nova na sala aberta e pedido de amizade.", sample: "message" },
  "message-direct": { label: "Mensagem direta", hint: "Alguém escreveu para você numa conversa privada.", sample: "message-direct" },
  "mention": { label: "Menção", hint: "Alguém mencionou você com @.", sample: "mention" },
  "voice-enter": { label: "Você entrou na voz", hint: "Ao entrar numa sala de voz ou ligação.", sample: "voice-enter" },
  "voice-leave": { label: "Você saiu da voz", hint: "Ao sair da sala de voz ou encerrar a ligação.", sample: "voice-leave" },
  "user-join": { label: "Alguém entrou na voz", hint: "Outra pessoa entrou na sala em que você está.", sample: "user-join" },
  "user-leave": { label: "Alguém saiu da voz", hint: "Outra pessoa saiu da sala em que você está.", sample: "user-leave" },
  "mic-mute": { label: "Microfone mutado", hint: "Ao desligar o seu microfone.", sample: "mic-mute" },
  "mic-unmute": { label: "Microfone ativado", hint: "Ao ligar o seu microfone de novo.", sample: "mic-unmute" },
  "audio-mute": { label: "Som desligado", hint: "Ao ensurdecer (parar de ouvir a chamada).", sample: "audio-mute" },
  "audio-unmute": { label: "Som ligado", hint: "Ao voltar a ouvir a chamada.", sample: "audio-unmute" },
  "stream-start": { label: "Transmissão começou", hint: "Você ou alguém da sala começou a mostrar a tela.", sample: "stream-start" },
  "stream-stop": { label: "Transmissão terminou", hint: "Você parou de mostrar a tela.", sample: "stream-stop" },
  "viewer-join": { label: "Alguém começou a assistir", hint: "Uma pessoa abriu a sua transmissão.", sample: "viewer-join" },
  "viewer-leave": { label: "Alguém parou de assistir", hint: "Uma pessoa fechou a sua transmissão.", sample: "viewer-leave" },
  "call-ring": { label: "Ligação recebida", hint: "O toque enquanto alguém liga para você.", sample: "call-ring" },
  "call-outgoing": { label: "Chamando", hint: "O retorno enquanto você espera a outra pessoa atender.", sample: "call-outgoing" },
  "call-connected": { label: "Chamada conectada", hint: "A ligação privada foi atendida, ou a voz voltou depois de cair.", sample: "call-connected" },
  "call-disconnected": { label: "Chamada caiu", hint: "A conexão da voz caiu e o Dispeak está tentando voltar.", sample: "call-disconnected" },
  "bug": { label: "Inseto do “Reportar um bug”", hint: "Os efeitos da animação ao enviar um relato.", sample: "bug-squash" },
};
const allSounds = (on: boolean) => Object.fromEntries(UI_SOUND_TOGGLES.map((toggle) => [toggle, on])) as AppPreferences["uiSounds"];

export function NotificationSettings() {
  const preferences = useAppPreferences();
  const [permission, setPermission] = useState<NotificationPermissionState>(readNotificationPermission);
  async function changeDesktop(next: boolean) {
    if (!next) { set({ desktopNotifications: false }); return; }
    let current = readNotificationPermission();
    if (current === "default") { try { current = await Notification.requestPermission(); } catch { current = readNotificationPermission(); /* navegador antigo sem a forma com Promise */ } }
    setPermission(current);
    set({ desktopNotifications: current === "granted" });
  }
  const permissionHint = permission === "unsupported" ? "Este navegador não oferece notificações do sistema." : permission === "denied" ? "As notificações estão bloqueadas para o Dispeak. Libere nas permissões do site (cadeado na barra de endereço) e ligue de novo." : "Menções, mensagens diretas, pedidos de amizade e ligações aparecem como notificação quando o Dispeak está em segundo plano.";
  return <>
    <SettingsBlock title="Notificações do sistema">
      <SettingsSwitchRow id="pref-desktop-notifications" label="Ativar notificações do sistema" hint={permissionHint} checked={preferences.desktopNotifications && permission === "granted"} disabled={permission === "unsupported" || permission === "denied"} onChange={(next) => void changeDesktop(next)} />
      {preferences.desktopNotifications && permission === "granted" && <Button size="sm" className="w-fit" onClick={() => showSystemNotification({ title: "Dispeak", body: "As notificações estão funcionando.", tag: "dispeak-test" })}>Enviar notificação de teste</Button>}
    </SettingsBlock>
    <SettingsBlock title="Sons do aplicativo" description="Os toques curtos do Dispeak, tocados na saída de áudio escolhida em Voz e vídeo. Não mexem no volume das vozes nem das transmissões.">
      <div className="grid gap-2">
        <span className="flex items-baseline justify-between gap-3"><label htmlFor="pref-ui-sound-volume" className={SETTINGS_FIELD_LABEL}>Volume dos sons</label><b className="text-sm font-semibold tabular-nums text-stone-700 dark:text-stone-200">{preferences.uiSoundVolume}%</b></span>
        <input id="pref-ui-sound-volume" className="range-slider text-brand-500" type="range" min={0} max={100} step={5} value={preferences.uiSoundVolume} onChange={(event) => set({ uiSoundVolume: Number(event.target.value) })} onPointerUp={() => { primeUiSounds(); playUiSound("message"); }} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <small className={SETTINGS_HINT}>{UI_SOUND_TOGGLES.filter((toggle) => preferences.uiSounds[toggle]).length} de {UI_SOUND_TOGGLES.length} sons ligados</small>
        <span className="flex gap-2"><Button size="sm" onClick={() => set({ uiSounds: allSounds(true) })}>Ligar todos</Button><Button size="sm" onClick={() => set({ uiSounds: allSounds(false) })}>Desligar todos</Button></span>
      </div>
      {UI_SOUND_SECTIONS.map((section) => <section key={section.title} className="grid gap-1.5" aria-label={`Sons: ${section.title}`}>
        <h4 className="text-xs font-semibold text-stone-500 dark:text-stone-400">{section.title}</h4>
        <ul className="grid divide-y divide-stone-200 rounded-lg border border-stone-200 dark:divide-stone-700 dark:border-stone-700">
          {section.toggles.map((toggle) => { const meta = SOUND_LABELS[toggle]; const on = preferences.uiSounds[toggle]; return <li key={toggle} className="flex items-center gap-3 px-3 py-2.5">
            <span className="grid min-w-0 flex-1 gap-0.5"><span id={`pref-sound-${toggle}-label`} className="text-sm font-medium text-stone-800 dark:text-stone-100">{meta.label}</span><small className="text-xs text-stone-500 dark:text-stone-400">{meta.hint}</small></span>
            <IconButton size="sm" disabled={!on || preferences.uiSoundVolume === 0} onClick={() => { primeUiSounds(); playUiSound(meta.sample); }} aria-label={`Ouvir: ${meta.label}`} title="Ouvir"><RiPlayFill className="h-4 w-4" /></IconButton>
            <button type="button" role="switch" aria-checked={on} aria-labelledby={`pref-sound-${toggle}-label`} className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${on ? "bg-brand-500" : "bg-stone-300 dark:bg-stone-600"}`} onClick={() => set({ uiSounds: { ...preferences.uiSounds, [toggle]: !on } })}><i className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm left-0.5 transition-transform duration-160 ease-in-out ${on ? "translate-x-4" : ""}`} aria-hidden="true" /></button>
          </li>; })}
        </ul>
      </section>)}
    </SettingsBlock>
  </>;
}

export function PrivacySettings() {
  const preferences = useAppPreferences();
  return <>
    <SettingsBlock title="Atividade">
      <SettingsSwitchRow id="pref-typing-send" label="Avisar quando eu estiver digitando" hint="Desligado, ninguém vê “digitando…” enquanto você escreve. Você continua vendo os outros." checked={preferences.sendTypingIndicator} onChange={(sendTypingIndicator) => set({ sendTypingIndicator })} />
    </SettingsBlock>
    <SettingsBlock title="Notificações">
      <SettingsSwitchRow id="pref-notification-preview" label="Mostrar o texto da mensagem nas notificações do sistema" hint="Desligado, a notificação diz só quem chamou você, sem o conteúdo — útil com a tela compartilhada." checked={preferences.notificationPreview} onChange={(notificationPreview) => set({ notificationPreview })} />
    </SettingsBlock>
    <SettingsBlock title="Onde ficam estas preferências">
      <p className={SETTINGS_HINT}>Aparência, acessibilidade, chat, notificações, atalhos e estas opções ficam só neste navegador (ou no app desktop deste computador). O Dispeak não envia nada disso ao servidor e não usa rastreamento.</p>
    </SettingsBlock>
  </>;
}

export function KeybindSettings() {
  const preferences = useAppPreferences();
  const keys = (list: string[]) => <span className="flex shrink-0 items-center gap-1">{list.map((key, index) => <span key={`${key}-${index}`} className="flex items-center gap-1">{index > 0 && <span className="text-xs text-stone-400" aria-hidden="true">+</span>}<Keycap>{key}</Keycap></span>)}</span>;
  return <>
    <SettingsBlock title="Atalhos globais" description="Funcionam em qualquer lugar do Dispeak com a janela em foco, inclusive enquanto você digita.">
      <SettingsSwitchRow id="pref-shortcuts" label="Ativar atalhos de teclado" checked={preferences.keyboardShortcuts} onChange={(keyboardShortcuts) => set({ keyboardShortcuts })} />
      <ul className={`grid divide-y divide-stone-200 rounded-lg border border-stone-200 dark:divide-stone-700 dark:border-stone-700 ${preferences.keyboardShortcuts ? "" : "opacity-50"}`} aria-label="Atalhos globais">
        {KEYBOARD_SHORTCUTS.map((shortcut) => <li key={shortcut.id} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm text-stone-700 dark:text-stone-200"><span>{shortcut.label}</span>{keys(shortcut.keys)}</li>)}
      </ul>
    </SettingsBlock>
    <SettingsBlock title="Sempre disponíveis">
      <ul className="grid divide-y divide-stone-200 rounded-lg border border-stone-200 dark:divide-stone-700 dark:border-stone-700" aria-label="Atalhos fixos">
        {BUILT_IN_SHORTCUTS.map((shortcut) => <li key={shortcut.label} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm text-stone-700 dark:text-stone-200"><span>{shortcut.label}</span>{keys(shortcut.keys)}</li>)}
      </ul>
    </SettingsBlock>
  </>;
}

export function AdvancedSettings({ userId }: { userId: string }) {
  const preferences = useAppPreferences();
  const [copied, setCopied] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  async function copyId() { try { await navigator.clipboard.writeText(userId); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* área de transferência bloqueada: o ID continua visível para copiar à mão */ } }
  return <>
    <SettingsBlock title="Desenvolvedor">
      <SettingsSwitchRow id="pref-developer-mode" label="Modo desenvolvedor" hint="Mostra “Copiar ID” nas ações das mensagens e no menu do servidor, para relatar bugs ou integrar ferramentas." checked={preferences.developerMode} onChange={(developerMode) => set({ developerMode })} />
      <div className="flex items-center justify-between gap-4">
        <span className="grid min-w-0 gap-1"><span className={SETTINGS_FIELD_LABEL}>ID da sua conta</span><code className="truncate font-mono text-sm text-stone-500 dark:text-stone-400">{userId}</code></span>
        <Button size="sm" onClick={() => void copyId()}><RiFileCopyFill className="h-4 w-4" />{copied ? "Copiado" : "Copiar"}</Button>
      </div>
    </SettingsBlock>
    <SettingsBlock title="Restaurar" description="Volta Aparência, Acessibilidade, Mensagens e mídia, Notificações, Privacidade, Atalhos e Avançado ao padrão. Tema, voz e conta não mudam.">
      <Button size="sm" className="w-fit" onClick={() => { resetAppPreferences(); setResetDone(true); }}><RiRestartFill className="h-4 w-4" />{resetDone ? "Padrões restaurados" : "Restaurar padrões"}</Button>
    </SettingsBlock>
  </>;
}

/* Decisão de quem vê a landing pública em "/". Lógica pura (FE-08): o servidor (app/page.tsx) chama
   shouldShowLanding; o mesmo critério roda no navegador pelo LANDING_GATE_SCRIPT, para o que o servidor não enxerga
   (fragmento #invite=/#reset-password=, app antigo sem o marcador no user agent). */

/** Cookie de sessão do backend (HttpOnly). Só aparece no servidor do frontend quando backend e frontend dividem o domínio. */
export const SESSION_COOKIE = "circulo_session";
/** Marcador legível que o app grava ao confirmar a sessão (account-gate.tsx), porque o cookie acima costuma ficar em outra origem. */
export const SESSION_HINT_COOKIE = "dispeak-session";
/** Token que o app desktop (WPF + WebView2) acrescenta ao user agent. */
export const DESKTOP_UA_TOKEN = "DispeakDesktop";
/** Parâmetro de "/" que abre direto a tela de login/cadastro (botão Entrar). */
export const ENTER_PARAM = "entrar";

export interface LandingRequest {
  cookieHeader?: string | null;
  userAgent?: string | null;
  searchParams?: Record<string, string | string[] | undefined>;
}

function hasCookie(header: string, name: string): boolean {
  return header.split(";").some((part) => part.trim().startsWith(`${name}=`) && part.trim().length > name.length + 1);
}

/** A landing só substitui o "/" puro de quem não está logado e não usa o app desktop. */
export function shouldShowLanding({ cookieHeader, userAgent, searchParams }: LandingRequest): boolean {
  if (userAgent?.includes(DESKTOP_UA_TOKEN)) return false;
  if (searchParams && Object.keys(searchParams).length > 0) return false;
  const cookies = cookieHeader ?? "";
  return !hasCookie(cookies, SESSION_COOKIE) && !hasCookie(cookies, SESSION_HINT_COOKIE);
}

/** Destino do botão Entrar e dos redirecionamentos da landing para o app (preserva o fragmento de convite/redefinição). */
export const enterUrl = (hash = "") => `/?${ENTER_PARAM}=1${hash}`;

/** Roda antes da primeira pintura da landing (dentro da raiz dela, que carrega o data-theme): aplica o tema e, se o servidor não tinha como saber, manda para o app. */
export const LANDING_GATE_SCRIPT = `(function(){try{var d=document.currentScript.parentElement,t=null;try{t=localStorage.getItem("dispeak-theme")}catch(e){}
if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.setAttribute("data-theme",t);
var w=window;if(location.hash.length>1||(w.chrome&&w.chrome.webview)||navigator.userAgent.indexOf("${DESKTOP_UA_TOKEN}")>-1||/(^|; )${SESSION_HINT_COOKIE}=/.test(document.cookie))location.replace("/?${ENTER_PARAM}=1"+location.hash)}catch(e){}})();`;

/** Gravado pelo app logado: a landing não aparece mais neste navegador enquanto a sessão durar (30 dias, como o cookie do backend). */
export function sessionHintCookie(active: boolean): string {
  return `${SESSION_HINT_COOKIE}=${active ? "1" : ""}; path=/; max-age=${active ? 60 * 60 * 24 * 30 : 0}; samesite=lax`;
}

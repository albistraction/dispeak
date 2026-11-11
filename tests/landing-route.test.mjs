import assert from "node:assert/strict";
import test from "node:test";
import { LANDING_GATE_SCRIPT, enterUrl, sessionHintCookie, shouldShowLanding } from "../frontend/app/landing/landing-route.ts";

const chrome = "Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537.36";

test("visitante sem sessão em / vê a landing", () => {
  assert.equal(shouldShowLanding({ cookieHeader: null, userAgent: chrome, searchParams: {} }), true);
  assert.equal(shouldShowLanding({ cookieHeader: "outro=1", userAgent: chrome }), true);
});

test("sessão (cookie do backend ou marcador do app) pula a landing", () => {
  assert.equal(shouldShowLanding({ cookieHeader: "circulo_session=abc", userAgent: chrome }), false);
  assert.equal(shouldShowLanding({ cookieHeader: "a=1; dispeak-session=1", userAgent: chrome }), false);
  assert.equal(shouldShowLanding({ cookieHeader: "dispeak-session=", userAgent: chrome }), true);
});

test("app desktop nunca vê a landing", () => {
  assert.equal(shouldShowLanding({ cookieHeader: null, userAgent: `${chrome} Edg/130 DispeakDesktop` }), false);
});

test("/?entrar=1 e qualquer outro parâmetro abrem o app", () => {
  assert.equal(shouldShowLanding({ searchParams: { entrar: "1" } }), false);
  assert.equal(shouldShowLanding({ searchParams: { x: "y" } }), false);
});

test("marcador de sessão: grava por 30 dias e expira ao sair", () => {
  assert.match(sessionHintCookie(true), /^dispeak-session=1; path=\/; max-age=2592000/);
  assert.match(sessionHintCookie(false), /max-age=0/);
});

test("script do navegador cobre fragmento, WebView2 e marcador", () => {
  assert.match(LANDING_GATE_SCRIPT, /location\.hash/);
  assert.match(LANDING_GATE_SCRIPT, /chrome\.webview/);
  assert.match(LANDING_GATE_SCRIPT, /DispeakDesktop/);
  assert.match(LANDING_GATE_SCRIPT, /dispeak-session/);
  assert.doesNotThrow(() => new Function(LANDING_GATE_SCRIPT));
});

test("destino do app preserva o fragmento", () => {
  assert.equal(enterUrl(), "/?entrar=1");
  assert.equal(enterUrl("#invite=abc"), "/?entrar=1#invite=abc");
});

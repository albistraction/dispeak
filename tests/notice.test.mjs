import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { NOTICE_DURATION_MS, noticeKindFor, splitNoticeText, toNotice } from "../frontend/app/ui/notice.ts";

const root = new URL("../", import.meta.url);

test("o tipo do aviso sai do próprio texto: carregando, erro, aviso, sucesso, informação", () => {
  assert.equal(noticeKindFor("Conectando à transmissão…"), "loading");
  assert.equal(noticeKindFor("A sinalização caiu. Reconectando a chamada (o áudio continua)…"), "loading");
  assert.equal(noticeKindFor("Não foi possível enviar o arquivo."), "error");
  assert.equal(noticeKindFor("Permissão do microfone negada para gravar a mensagem."), "error");
  assert.equal(noticeKindFor("O supressor de ruído travou neste dispositivo. Reconfigurando o microfone…"), "error", "erro com reticências continua erro");
  assert.equal(noticeKindFor("Essa transmissão não está mais disponível."), "warning");
  assert.equal(noticeKindFor("O navegador bloqueou a retomada automática. Clique novamente em Retomar vídeo."), "warning");
  assert.equal(noticeKindFor("Convite do servidor copiado. Ao abrir o link, seu amigo entra automaticamente."), "success");
  assert.equal(noticeKindFor("Seu voto foi enviado."), "success");
  assert.equal(noticeKindFor("Conversa privada com Ana."), "info");
});

test("texto longo vira título + descrição sem perder nenhuma palavra; curto fica inteiro", () => {
  const text = "A sinalização caiu. Reconectando a chamada (o áudio continua)…";
  const { title, description } = splitNoticeText(text);
  assert.equal(title, "A sinalização caiu.");
  assert.equal(`${title} ${description}`, text);
  assert.deepEqual(splitNoticeText("Seu voto foi enviado."), { title: "Seu voto foi enviado." });
  assert.deepEqual(splitNoticeText("Votação aprovada: a sessão sincronizada foi pausada para todos."), { title: "Votação aprovada: a sessão sincronizada foi pausada para todos." });
});

test("toNotice aceita texto ou objeto com tipo, ação e descrição; vazio some", () => {
  assert.equal(toNotice(""), null);
  assert.equal(toNotice("   "), null);
  assert.deepEqual(toNotice("Seu voto foi enviado."), { kind: "success", title: "Seu voto foi enviado." });
  const onClick = () => undefined;
  assert.deepEqual(toNotice({ kind: "error", title: "Arquivo grande demais.", action: { label: "Tentar de novo", onClick } }), { kind: "error", title: "Arquivo grande demais.", action: { label: "Tentar de novo", onClick } });
  assert.equal(toNotice({ title: "Abrindo…" }).kind, "loading");
});

test("só o carregamento fica até ser trocado; erro fica mais que informação", () => {
  assert.ok(NOTICE_DURATION_MS.loading > NOTICE_DURATION_MS.error);
  assert.ok(NOTICE_DURATION_MS.error > NOTICE_DURATION_MS.info);
  assert.equal(NOTICE_DURATION_MS.info, 4200);
});

test("um único componente de aviso para o app inteiro: topo, role=status, fechar, tema claro e escuro", async () => {
  const toast = await readFile(new URL("frontend/app/ui/toast.tsx", root), "utf8");
  // desde o ADR 0008 o cartão é o Toast da HeroUI (região com role/aria-live e fechar próprios), no topo, z 1200,
  // fila própria por tela e sem expirar sozinho: quem manda no tempo é o useNotice
  assert.match(toast, /<HeroToast\.Provider placement="top" queue=\{queue\} className="app-toast-region z-\[1200\]" \/>/);
  assert.match(toast, /new ToastQueue\(\{ maxVisibleToasts: 1 \}\)/);
  assert.match(toast, /timeout: 0,/);
  assert.match(toast, /return \(\) => \{ replaced = true; queue\.close\(id\); \};/);
  // cor da superfície vem dos tokens do Dispeak nos dois temas, nunca a branca no escuro
  const css = await readFile(new URL("frontend/app/globals.css", root), "utf8");
  assert.match(css, /\[data-theme="dark"\] \{[^}]*--overlay: var\(--color-stone-900\);/);
  for (const file of ["frontend/app/room-client.tsx", "frontend/app/workspace-client.tsx", "frontend/app/bug-report.tsx"]) {
    const source = await readFile(new URL(file, root), "utf8");
    assert.match(source, /const \[notice, setNotice, dismissNotice\] = useNotice\(\);/, file);
    assert.match(source, /<Toast notice=\{notice\} onDismiss=\{dismissNotice\} \/>/, file);
    assert.doesNotMatch(source, /window\.setTimeout\(\(\) => setNotice\(""\), 4200\)/, file);
  }
});

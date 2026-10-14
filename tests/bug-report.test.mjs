import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { UI_SOUND_PROFILES } from "../app/ui-sounds.ts";

const root = new URL("../", import.meta.url);

test("ui-sounds ganhou as três chaves novas da animação de bug report, com síntese de verdade", () => {
  for (const key of ["bug-scurry", "bug-portal-open", "bug-portal-close"]) {
    const profile = UI_SOUND_PROFILES[key];
    assert.ok(profile, `falta o perfil de som ${key}`);
    assert.ok(profile.tones.length > 1, `${key} deveria ter mais de um tom`);
    assert.ok(profile.volume > 0 && profile.volume < 0.1, `${key} deveria seguir o volume baixo padrão da UI`);
  }

  // "abrir" desce em frequência (mergulhar no portal) e "fechar" sobe
  // (emergir/encaixar de volta) — assinaturas sonoras opostas de propósito.
  const open = UI_SOUND_PROFILES["bug-portal-open"];
  const close = UI_SOUND_PROFILES["bug-portal-close"];
  const openFrequencies = open.tones.map(([frequency]) => frequency);
  const closeFrequencies = close.tones.map(([frequency]) => frequency);
  assert.ok(openFrequencies.every((frequency, index) => index === 0 || frequency < openFrequencies[index - 1]));
  assert.ok(closeFrequencies.every((frequency, index) => index === 0 || frequency > closeFrequencies[index - 1]));
});

test("backend expõe /api/bug-reports autenticado e lê BUG_REPORT_EMAIL de IConfiguration, nunca hardcoded", async () => {
  const [program, emailSender, models] = await Promise.all([
    readFile(new URL("backend/Program.cs", root), "utf8"),
    readFile(new URL("backend/EmailSender.cs", root), "utf8"),
    readFile(new URL("backend/Models.cs", root), "utf8"),
  ]);

  const [, endpoint] = program.match(/(app\.MapPost\("\/api\/bug-reports",[\s\S]*?\n}\);)/) ?? [];
  assert.ok(endpoint, "não achei o handler de /api/bug-reports em Program.cs");
  // Primeira linha do handler é autorização, igual ao resto do backend.
  assert.match(endpoint, /var user = await CurrentUser\(context, db, ct\);\s*\n\s*if \(user is null\) return Results\.Unauthorized\(\);/);
  // Identidade nunca vem do corpo da requisição (BugReportRequest não tem
  // nome/e-mail) — só do usuário autenticado.
  assert.match(endpoint, /emailSender\.SendBugReportAsync\(user, title, description, userAgent, ct\)/);

  assert.match(models, /record BugReportRequest\(string Title, string Description\)/);
  assert.doesNotMatch(models.match(/record BugReportRequest\([^)]*\)/)[0], /DisplayName|Email|UserId/);

  assert.match(emailSender, /SendBugReportAsync\(/);
  assert.match(emailSender, /configuration\["BUG_REPORT_EMAIL"\]/);
  assert.doesNotMatch(emailSender, /"[\w.+-]+@[\w.-]+\.\w+"/, "o e-mail de destino não pode estar hardcoded no código");
});

test("backend não quebra sem BUG_REPORT_EMAIL — só loga aviso e responde graciosamente", async () => {
  const emailSender = await readFile(new URL("backend/EmailSender.cs", root), "utf8");
  assert.match(emailSender, /IsBugReportConfigured/);
  assert.match(emailSender, /logger\.LogWarning\("Report de bug não enviado/);
});

test("frontend tem o botão flutuante e o modal de reportar bug, montados uma vez no workspace", async () => {
  const [bugReport, workspace] = await Promise.all([
    readFile(new URL("app/bug-report.tsx", root), "utf8"),
    readFile(new URL("app/workspace-client.tsx", root), "utf8"),
  ]);

  assert.match(bugReport, /"use client"/);
  assert.match(bugReport, /RiBugFill/);
  assert.match(bugReport, /<Dialog open={open} onClose={closeModal}/);
  assert.match(bugReport, /api<\{ message: string \}>\("\/api\/bug-reports", \{ method: "POST"/);
  assert.match(bugReport, /createPortal\(/);
  assert.match(bugReport, /getBoundingClientRect/);
  assert.match(bugReport, /bug-vortex/);

  assert.match(workspace, /import \{ BugReportWidget \} from "\.\/bug-report"/);
  assert.match(workspace, /<BugReportWidget \/>/);
});

// Feedback real de uso: a primeira versão tocava a animação em QUALQUER
// fechamento do modal (cancelar, backdrop, Esc, sucesso) — ficou estranho
// fechar sem reportar e ver o inseto sumir num portal. Agora só o envio
// COM SUCESSO dispara a festa; os outros fechamentos são instantâneos.
test("animação só acontece depois de reportar com sucesso — cancelar/backdrop/Esc fecham sem festa", async () => {
  const bugReport = await readFile(new URL("app/bug-report.tsx", root), "utf8");

  // As 6 fases da celebração, nesta ordem de transição.
  assert.match(bugReport, /"run-in" \| "vortex-open" \| "waiting" \| "vortex-close" \| "pop-out" \| "run-out"/);

  // closeModal (sem animação) é o único handler de Cancelar/backdrop/Esc/X.
  assert.match(bugReport, /function closeModal\(\) \{\s*\n\s*setOpen\(false\);\s*\n\s*setError\(""\);\s*\n\s*\}/);
  assert.match(bugReport, /useEscapeClose\(open, closeModal\)/);
  assert.match(bugReport, /onClick={closeModal}/);
  assert.doesNotMatch(bugReport, /closeModal[\s\S]{0,80}runCelebration/);

  // runCelebration só é chamado dentro de submit(), depois do POST ter dado certo.
  assert.match(bugReport, /await api<\{ message: string \}>\("\/api\/bug-reports"[\s\S]{0,250}void runCelebration\(\);/);
});

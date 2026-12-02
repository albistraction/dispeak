import assert from "node:assert/strict";
import test from "node:test";
import {
  callStartedAtByChannel,
  createRevisionTracker,
  createVoiceRosterStore,
  deriveVisibleMembers,
  formatCallElapsed,
  hasAnyActiveSession,
  isStaleRevision,
  recordAppliedRevision,
  reconcileVoiceRosterSnapshot,
  removeVoiceSession,
  resetRevisions,
  sessionKeyFor,
  upsertVoiceSession,
  voicePresenceLeavePath,
} from "../frontend/app/workspace-client/voice-roster.ts";

function member(overrides = {}) {
  return {
    channelId: "channel-1",
    userId: "user-a",
    sessionId: "session-1",
    displayName: "Fulano",
    level: 0,
    muted: false,
    outputMuted: false,
    joinedAt: "2026-01-01T00:00:00.000Z",
    lastSeen: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

test("Joined(A) seguido de Left(A) remove a sessão", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member(), 1);
  assert.equal(hasAnyActiveSession(store, "user-a"), true);
  removeVoiceSession(store, "user-a", "session-1");
  assert.equal(hasAnyActiveSession(store, "user-a"), false);
  assert.deepEqual(deriveVisibleMembers(store), []);
});

test("Joined(A2) seguido de Left(A1) mantém o usuário visível", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member({ sessionId: "session-1" }), 1);
  upsertVoiceSession(store, member({ sessionId: "session-2" }), 2);
  removeVoiceSession(store, "user-a", "session-1");
  assert.equal(hasAnyActiveSession(store, "user-a"), true);
  const visible = deriveVisibleMembers(store);
  assert.equal(visible.length, 1);
  assert.equal(visible[0].sessionId, "session-2");
});

test("duas abas do mesmo usuário: saída de uma mantém a outra", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member({ sessionId: "tab-1", displayName: "Fulano (aba 1)" }), 10);
  upsertVoiceSession(store, member({ sessionId: "tab-2", displayName: "Fulano (aba 2)" }), 20);
  removeVoiceSession(store, "user-a", "tab-1");
  assert.equal(deriveVisibleMembers(store).length, 1);
  assert.equal(deriveVisibleMembers(store)[0].sessionId, "tab-2");
  removeVoiceSession(store, "user-a", "tab-2");
  assert.equal(deriveVisibleMembers(store).length, 0);
});

test("evento com revisão antiga é ignorado", () => {
  const tracker = createRevisionTracker();
  recordAppliedRevision(tracker, "channel-1", 5);
  assert.equal(isStaleRevision(tracker, "channel-1", 5), true, "revisão igual à já aplicada é descartada");
  assert.equal(isStaleRevision(tracker, "channel-1", 3), true, "revisão menor é descartada");
  assert.equal(isStaleRevision(tracker, "channel-1", 6), false, "revisão maior é aceita");
  assert.equal(isStaleRevision(tracker, "channel-2", 1), false, "canal diferente não é afetado");
});

test("revisão de uma época nova (backend reiniciado) nunca é descartada como atrasada", () => {
  const tracker = createRevisionTracker();
  recordAppliedRevision(tracker, "channel-1", 40, "processo-antigo");
  assert.equal(isStaleRevision(tracker, "channel-1", 1, "processo-antigo"), true, "mesma época: revisão menor continua atrasada");
  assert.equal(isStaleRevision(tracker, "channel-1", 1, "processo-novo"), false, "época nova recomeça a numeração");
  recordAppliedRevision(tracker, "channel-1", 1, "processo-novo");
  assert.equal(isStaleRevision(tracker, "channel-1", 1, "processo-novo"), true, "a numeração nova passa a valer");
  assert.equal(isStaleRevision(tracker, "channel-1", 2, "processo-novo"), false);
});

test("resync autoritativo zera as revisões: o próximo push nunca é descartado", () => {
  const tracker = createRevisionTracker();
  recordAppliedRevision(tracker, "channel-1", 40);
  recordAppliedRevision(tracker, "channel-2", 7);
  resetRevisions(tracker, "channel-1");
  assert.equal(isStaleRevision(tracker, "channel-1", 1), false);
  assert.equal(isStaleRevision(tracker, "channel-2", 7), true, "outro canal preservado");
  resetRevisions(tracker);
  assert.equal(isStaleRevision(tracker, "channel-2", 1), false, "sem canal zera todos");
});

test("eventos são entregues/aplicados na ordem produzida (revisão crescente nunca regride)", () => {
  const store = createVoiceRosterStore();
  const tracker = createRevisionTracker();
  const applyInOrder = [1, 2, 3];
  for (const revision of applyInOrder) {
    if (isStaleRevision(tracker, "channel-1", revision)) continue;
    recordAppliedRevision(tracker, "channel-1", revision);
    upsertVoiceSession(store, member({ level: revision * 10 }), revision);
  }
  assert.equal(deriveVisibleMembers(store)[0].level, 30);
});

test("reconexão aplica snapshot autoritativo (soma quem estava faltando)", () => {
  const store = createVoiceRosterStore();
  reconcileVoiceRosterSnapshot(store, [member({ userId: "user-a" }), member({ userId: "user-b", sessionId: "session-2" })], {
    now: 100,
    fetchStartedAt: 0,
    isRecentlyDeparted: () => false,
  });
  const visible = deriveVisibleMembers(store).map((item) => item.userId).sort();
  assert.deepEqual(visible, ["user-a", "user-b"]);
});

test("snapshot remove fantasmas (usuário que não está mais no snapshot autoritativo)", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member({ userId: "user-ghost" }), 1);
  reconcileVoiceRosterSnapshot(store, [], {
    now: 100,
    fetchStartedAt: 50,
    isRecentlyDeparted: () => false,
  });
  assert.deepEqual(deriveVisibleMembers(store), []);
});

test("snapshot não apaga sessão que chegou (por push) DEPOIS do snapshot ter começado a ser buscado", () => {
  const store = createVoiceRosterStore();
  const fetchStartedAt = 100;
  // Sessão chega por push DEPOIS do fetch começar, mas a resposta do fetch
  // (gerada antes disso) não a contém.
  upsertVoiceSession(store, member({ userId: "user-late" }), 150);
  reconcileVoiceRosterSnapshot(store, [], { now: 200, fetchStartedAt, isRecentlyDeparted: () => false });
  assert.equal(hasAnyActiveSession(store, "user-late"), true, "sessão mais nova que o snapshot nunca deveria ser apagada por ele");
});

test("aba em segundo plano continua presente — reconciliação não depende de heartbeat visual/RAF, só de receivedAt", () => {
  const store = createVoiceRosterStore();
  // Sessão registrada há muito tempo (aba oculta, sem novas amostras de nível
  // desde então) — a reconciliação não deve removê-la só por estar "velha",
  // só se ela não estiver mais no snapshot autoritativo.
  upsertVoiceSession(store, member({ userId: "user-background" }), 0);
  reconcileVoiceRosterSnapshot(store, [member({ userId: "user-background" })], {
    now: 999_999,
    fetchStartedAt: 999_000,
    isRecentlyDeparted: () => false,
  });
  assert.equal(hasAnyActiveSession(store, "user-background"), true);
});

test("usuário que saiu explicitamente há pouco não é ressuscitado por um snapshot atrasado", () => {
  const store = createVoiceRosterStore();
  reconcileVoiceRosterSnapshot(store, [member({ userId: "user-departed" })], {
    now: 100,
    fetchStartedAt: 0,
    isRecentlyDeparted: (userId) => userId === "user-departed",
  });
  assert.equal(hasAnyActiveSession(store, "user-departed"), false);
});

test("não há pisca-pisca durante uma retomada válida: a mesma sessão sendo reaplicada não gera fantasma nem duplicata", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member(), 1);
  upsertVoiceSession(store, member({ level: 5 }), 2); // mesma sessão, atualização
  assert.equal(deriveVisibleMembers(store).length, 1);
  assert.equal(deriveVisibleMembers(store)[0].level, 5);
});

test("sessionKeyFor trata sessionId ausente/vazio como um slot único por usuário (compatibilidade com payload degradado)", () => {
  assert.equal(sessionKeyFor(undefined), sessionKeyFor(null));
  assert.equal(sessionKeyFor(""), sessionKeyFor(undefined));
  assert.notEqual(sessionKeyFor("session-1"), sessionKeyFor(undefined));
});

test("payload sem sessionId (Postgres frio) não conflita com uma sessão viva com sessionId real", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member({ sessionId: undefined }), 1);
  upsertVoiceSession(store, member({ sessionId: "session-live" }), 2);
  assert.equal(deriveVisibleMembers(store).length, 1, "mesmo usuário, duas fontes — ainda uma linha na sidebar");
  removeVoiceSession(store, "user-a", "session-live");
  assert.equal(hasAnyActiveSession(store, "user-a"), true, "a entrada sem sessão (Postgres) não foi removida por engano");
});

test("callStartedAtByChannel usa o tempo da chamada vindo do servidor, não o joinedAt de cada um", () => {
  const starts = callStartedAtByChannel([
    member({ userId: "a", joinedAt: "2026-01-01T00:10:00.000Z", callStartedAt: "2026-01-01T00:00:00.000Z" }),
    member({ userId: "b", joinedAt: "2026-01-01T00:05:00.000Z" }),
    member({ userId: "c", channelId: "channel-2", joinedAt: "2026-01-01T01:00:00.000Z" }),
    member({ userId: "d", channelId: "channel-2", joinedAt: "2026-01-01T00:30:00.000Z", callStartedAt: null }),
  ]);
  assert.equal(starts.get("channel-1"), Date.parse("2026-01-01T00:00:00.000Z"));
  // servidor antigo (sem callStartedAt): menor joinedAt dos membros atuais
  assert.equal(starts.get("channel-2"), Date.parse("2026-01-01T00:30:00.000Z"));
  assert.equal(starts.has("channel-3"), false);
});

test("callStartedAtByChannel: membro com início de uma chamada anterior não segura o cronômetro", () => {
  const starts = callStartedAtByChannel([
    member({ userId: "a", joinedAt: "2026-01-01T00:00:00.000Z", callStartedAt: "2026-01-01T00:00:00.000Z" }),
    member({ userId: "b", joinedAt: "2026-01-01T02:00:00.000Z", callStartedAt: "2026-01-01T02:00:00.000Z" }),
  ]);
  assert.equal(starts.get("channel-1"), Date.parse("2026-01-01T02:00:00.000Z"));
});

test("formatCallElapsed usa m:ss abaixo de 1 hora e h:mm:ss a partir dela, nunca negativo", () => {
  assert.equal(formatCallElapsed(0), "0:00");
  assert.equal(formatCallElapsed(65_000), "1:05");
  assert.equal(formatCallElapsed(59 * 60_000 + 59_000), "59:59");
  assert.equal(formatCallElapsed(3_600_000), "1:00:00");
  assert.equal(formatCallElapsed(3 * 3_600_000 + 7 * 60_000 + 9_000), "3:07:09");
  assert.equal(formatCallElapsed(-5_000), "0:00");
});

// RT-01: a saída da presença de voz de UMA aba leva a sessão dela; sem sessão confirmada, o caminho antigo (compatibilidade).
test("saída da presença de voz leva só a sessão desta aba", () => {
  assert.equal(voicePresenceLeavePath("a b/c"), "/api/voice/presence?sessionId=a%20b%2Fc");
  assert.equal(voicePresenceLeavePath("s-1", "/api/voice/presence/leave"), "/api/voice/presence/leave?sessionId=s-1");
  assert.equal(voicePresenceLeavePath(null), "/api/voice/presence");
});

// S2: a última revisão é guardada por (canal, época). Duas origens intercaladas (réplicas, ou um
// evento atrasado do processo antigo depois do novo) não apagam a numeração uma da outra.
test("revisões de épocas intercaladas não se apagam", () => {
  const tracker = createRevisionTracker();
  recordAppliedRevision(tracker, "channel-1", 40, "A");
  recordAppliedRevision(tracker, "channel-1", 1, "B");
  assert.equal(isStaleRevision(tracker, "channel-1", 39, "A"), true, "um evento atrasado de A continua descartado depois de B");
  assert.equal(isStaleRevision(tracker, "channel-1", 1, "B"), true);
  assert.equal(isStaleRevision(tracker, "channel-1", 41, "A"), false);
  assert.equal(isStaleRevision(tracker, "channel-1", 2, "B"), false);
});

// Regressão (2026-12-02, selo "Ao vivo" fantasma): o snapshot gravava cada membro com receivedAt = now, sobrescrevendo
// um push MAIS NOVO da mesma sessão que chegou durante o GET (ex.: parou de transmitir).
test("push screenSharing:false depois de fetchStartedAt não é sobrescrito pelo snapshot (mais velho) com true", () => {
  const store = createVoiceRosterStore();
  const fetchStartedAt = 1_000;
  upsertVoiceSession(store, member({ screenSharing: false }), 1_500); // voice_roster_changed durante o GET
  reconcileVoiceRosterSnapshot(store, [member({ screenSharing: true })], { now: 2_000, fetchStartedAt, isRecentlyDeparted: () => false });
  assert.equal(deriveVisibleMembers(store)[0].screenSharing, false);
});

test("snapshot grava os membros com a idade do dado (fetchStartedAt), não com a hora da resposta", () => {
  const store = createVoiceRosterStore();
  upsertVoiceSession(store, member({ screenSharing: true }), 10);
  reconcileVoiceRosterSnapshot(store, [member({ screenSharing: false })], { now: 2_000, fetchStartedAt: 1_000, isRecentlyDeparted: () => false });
  assert.equal(deriveVisibleMembers(store)[0].screenSharing, false, "dado antigo (antes do GET) é atualizado pelo snapshot");
  assert.equal(store.get("user-a").get("session-1").receivedAt, 1_000);
});

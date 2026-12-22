import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { applyProfileToCall, applyProfileToDirect, applyProfileToMembers, applyProfileToMentions, applyProfileToSocial, applyProfileToUser, applyProfileToVoiceRoster, applyServerChange, applyServerSnapshot, parseProfileChange, parseServerChange } from "../frontend/app/workspace-client/profile-sync.ts";
import { createVoiceRosterStore, deriveVisibleMembers, upsertVoiceSession } from "../frontend/app/workspace-client/voice-roster.ts";

const root = new URL("../", import.meta.url);
const change = { userId: "ana", displayName: "Ana Nova", avatarUrl: "/nova.png", bannerUrl: "/faixa.png", bio: "oi", accentColor: "#112233" };

test("payload do socket é validado; campo opcional ausente vira null", () => {
  assert.deepEqual(parseProfileChange(change), change);
  assert.equal(parseProfileChange({ userId: "ana", displayName: "Ana", accentColor: "#112233" }).avatarUrl, null);
  for (const bad of [null, "x", {}, { ...change, userId: 1 }, { ...change, displayName: null }]) assert.equal(parseProfileChange(bad), null);
  assert.equal(parseServerChange({ serverId: "s", name: "S", accentColor: "#112233" }).iconUrl, null);
  for (const bad of [null, {}, { serverId: "s" }]) assert.equal(parseServerChange(bad), null);
});

test("a foto e o nome novos chegam a toda lista em que a pessoa aparece, sem tocar nas outras", () => {
  const social = { friends: [{ id: "ana", displayName: "Ana", presenceStatus: "busy" }, { id: "bia", displayName: "Bia" }], incoming: [{ id: "p1", userId: "ana", displayName: "Ana" }], outgoing: [] };
  const next = applyProfileToSocial(social, change);
  assert.equal(next.friends[0].avatarUrl, "/nova.png");
  assert.equal(next.friends[0].presenceStatus, "busy", "o perfil não mexe na presença");
  assert.equal(next.friends[1], social.friends[1]);
  assert.equal(next.incoming[0].displayName, "Ana Nova");
  assert.equal(next.outgoing, social.outgoing);
  assert.equal(applyProfileToDirect([{ id: "c", otherUserId: "ana", otherDisplayName: "Ana" }], change)[0].otherAvatarUrl, "/nova.png");
  const member = applyProfileToMembers([{ id: "ana", displayName: "Ana", roleIds: ["r"] }], change)[0];
  assert.deepEqual([member.displayName, member.roleIds], ["Ana Nova", ["r"]]);
  assert.equal(applyProfileToMentions([{ id: "m", senderUserId: "ana", senderDisplayName: "Ana" }], change)[0].senderDisplayName, "Ana Nova");
  assert.equal(applyProfileToCall({ callerId: "bia", calleeId: "ana", calleeDisplayName: "Ana" }, change).calleeDisplayName, "Ana Nova");
  assert.equal(applyProfileToCall(null, change), null);
});

test("perfil próprio: só na mesma conta, preservando e-mail e status", () => {
  const user = { id: "ana", displayName: "Ana", email: "a@exemplo.com", presenceStatus: "invisible" };
  assert.deepEqual(applyProfileToUser(user, change), { ...user, displayName: "Ana Nova", avatarUrl: "/nova.png", bannerUrl: "/faixa.png", bio: "oi", accentColor: "#112233" });
  const other = { ...user, id: "bia" };
  assert.equal(applyProfileToUser(other, change), other);
});

test("nada mudou = mesma referência (sem re-render); remover a foto conta como mudança", () => {
  const members = [{ id: "ana", displayName: "Ana Nova", avatarUrl: "/nova.png", accentColor: "#112233" }];
  assert.equal(applyProfileToMembers(members, change), members);
  assert.equal(applyProfileToMembers(members, { ...change, userId: "ninguem" }), members);
  assert.equal(applyProfileToMembers(members, { ...change, avatarUrl: null })[0].avatarUrl, null);
  const semFoto = [{ id: "ana", displayName: "Ana Nova", accentColor: "#112233" }];
  assert.equal(applyProfileToMembers(semFoto, { ...change, avatarUrl: null }), semFoto, "ausente e null são o mesmo");
});

test("sala de voz: atualiza todas as sessões da pessoa e mantém a idade do dado", () => {
  const store = createVoiceRosterStore();
  const voice = (sessionId) => ({ userId: "ana", sessionId, channelId: "v", displayName: "Ana", muted: true, level: 0, joinedAt: "2026-12-01T10:00:00Z" });
  upsertVoiceSession(store, voice("s1"), 10);
  upsertVoiceSession(store, voice("s2"), 20);
  assert.equal(applyProfileToVoiceRoster(store, change), true);
  assert.deepEqual([...store.get("ana").values()].map((entry) => [entry.member.avatarUrl, entry.member.muted, entry.receivedAt]), [["/nova.png", true, 10], ["/nova.png", true, 20]]);
  assert.equal(deriveVisibleMembers(store)[0].displayName, "Ana Nova");
  assert.equal(applyProfileToVoiceRoster(store, change), false);
  assert.equal(applyProfileToVoiceRoster(store, { ...change, userId: "fora" }), false);
});

test("servidor: troca só o perfil, nunca canais; o resync não acrescenta nem remove servidor", () => {
  const servers = [{ id: "s", name: "Antigo", ownerId: "ana", channels: [{ id: "c" }] }, { id: "t", name: "T", accentColor: "#68806e", channels: [] }];
  const next = applyServerChange(servers, { serverId: "s", name: "Novo", description: "d", iconUrl: "/i.png", bannerUrl: "/b.png", accentColor: "#abcdef" });
  assert.deepEqual([next[0].name, next[0].iconUrl, next[0].bannerUrl], ["Novo", "/i.png", "/b.png"]);
  assert.equal(next[0].channels, servers[0].channels);
  assert.equal(next[1], servers[1]);
  const synced = applyServerSnapshot(servers, [{ id: "s", name: "Novo", channels: [] }, { id: "z", name: "Z", channels: [] }]);
  assert.deepEqual(synced.map((item) => [item.id, item.name, item.channels.length]), [["s", "Novo", 1], ["t", "T", 0]]);
});

test("backend avisa quem vê o perfil, sem vazar e-mail nem presença; o cliente aplica os dois avisos", async () => {
  const read = (path) => readFile(new URL(path, root), "utf8");
  const [profile, server, social, workspace] = await Promise.all(["backend/Endpoints/ProfileEndpoints.cs", "backend/Endpoints/ServerEndpoints.cs", "backend/Data/Database.Social.cs", "frontend/app/workspace-client.tsx"].map(read));
  assert.match(profile, /PushToUsersAsync\(await db\.ListProfileAudienceIdsAsync\(updated\.Id, ct\), "profile_changed", ProfileChange\(updated\)\)/);
  assert.match(profile, /signaling\.UpdateUserIdentityAsync\(/);
  assert.match(profile, /ListFriendIdsAsync\(user\.Id, ct\), "social_changed"/);
  assert.doesNotMatch(profile.match(/object ProfileChange\(AppUser user\) => .*/)[0], /Email|PresenceStatus|Role/);
  assert.match(server, /"server_changed", ServerChange\(updated\)/);
  assert.match(social, /status IN \('accepted','pending'\)/);
  assert.match(workspace, /type === "profile_changed"/);
  assert.match(workspace, /type === "server_changed"/);
});

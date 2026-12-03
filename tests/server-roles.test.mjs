import assert from "node:assert/strict";
import test from "node:test";
import { dropRoleId, filterRoles, groupMembersForList, memberRoleColor, memberRoles, moveRoleId, normalizeRoleColor, sortRoles } from "../frontend/app/workspace-client/server-roles.ts";

const role = (id, position, extra = {}) => ({ id, serverId: "s", name: id, color: null, position, hoist: false, createdAt: `2026-10-0${position}T00:00:00Z`, memberCount: 0, ...extra });
const member = (id, displayName, presenceStatus = "online", roleIds = []) => ({ id, displayName, username: id, presenceStatus, isOwner: false, joinedAt: "", roleIds });

test("sortRoles: posição maior primeiro", () => {
  assert.deepEqual(sortRoles([role("a", 1), role("b", 3), role("c", 2)]).map((item) => item.id), ["b", "c", "a"]);
});

test("memberRoleColor: cor do cargo mais alto que tem cor", () => {
  const roles = [role("mod", 5, { color: null }), role("dj", 3, { color: "#C0533A" }), role("vip", 1, { color: "#2b9bd1" })];
  assert.equal(memberRoleColor(member("u", "Ana", "online", ["vip", "dj", "mod"]), roles), "#c0533a");
  assert.equal(memberRoleColor(member("u", "Ana", "online", ["mod"]), roles), null);
  assert.equal(memberRoleColor(member("u", "Ana", "online", ["sumiu"]), roles), null);
  assert.deepEqual(memberRoles(member("u", "Ana", "online", ["vip", "mod"]), roles).map((item) => item.id), ["mod", "vip"]);
});

test("groupMembersForList: cargos separados por posição, depois Disponível e Offline", () => {
  const roles = [role("mod", 5, { hoist: true, name: "Moderação" }), role("dj", 3, { hoist: true, name: "DJs" }), role("vip", 4)];
  const groups = groupMembersForList([
    member("1", "Zé", "online", ["dj", "mod"]),
    member("2", "Bia", "away", ["dj"]),
    member("3", "Ana", "online", ["vip"]),
    member("4", "Caio", "invisible", ["mod"]),
    member("5", "Duda", "busy"),
  ], roles);
  assert.deepEqual(groups.map((group) => [group.label, group.members.map((item) => item.displayName)]), [
    ["Moderação", ["Zé"]],
    ["DJs", ["Bia"]],
    ["Disponível", ["Ana", "Duda"]],
    ["Offline", ["Caio"]],
  ]);
});

test("groupMembersForList: grupos vazios somem", () => {
  assert.deepEqual(groupMembersForList([member("1", "Ana")], [role("mod", 1, { hoist: true })]).map((group) => group.key), ["online"]);
});

test("filterRoles e reordenação", () => {
  assert.deepEqual(filterRoles([{ name: "Cinéfilos" }, { name: "DJ" }], "cinefi").map((item) => item.name), ["Cinéfilos"]);
  assert.deepEqual(moveRoleId(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveRoleId(["a", "b", "c"], "a", -1), ["a", "b", "c"]);
  assert.deepEqual(dropRoleId(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
  assert.equal(normalizeRoleColor(" #ABCDEF "), "#abcdef");
  assert.equal(normalizeRoleColor("#abc"), null);
});

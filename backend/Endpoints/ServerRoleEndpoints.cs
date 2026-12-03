using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Cargos do servidor e atribuição a membros.
internal static class ServerRoleEndpoints
{
    public static WebApplication MapServerRoleEndpoints(this WebApplication app)
    {
        app.MapGet("/api/servers/{serverId:guid}/roles", async (Guid serverId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!await db.IsServerMemberAsync(serverId, user.Id, ct) && user.Role != "admin") return Results.NotFound(new { message = "Servidor não encontrado." });
            return Results.Ok(new { roles = await db.ListServerRolesAsync(serverId, ct) });
        });

        app.MapPost("/api/servers/{serverId:guid}/roles", async (Guid serverId, CreateServerRoleRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
            var values = ServerRoleRules.Normalize(input.Name, input.Color, input.Hoist);
            if (values is null) return Results.BadRequest(new { message = "O cargo precisa de um nome de 1 a 32 caracteres e, se tiver cor, um hexadecimal como #68806e." });
            if ((await db.ListServerRolesAsync(serverId, ct)).Count >= ServerRoleRules.MaxRolesPerServer) return Results.BadRequest(new { message = $"Um servidor pode ter até {ServerRoleRules.MaxRolesPerServer} cargos." });
            var role = await db.CreateServerRoleAsync(serverId, values, ct);
            await NotifyRolesChanged(serverId, db, realtime, ct);
            return Results.Created($"/api/servers/{serverId}/roles/{role.Id}", new { role });
        });

        app.MapPut("/api/servers/{serverId:guid}/roles/order", async (Guid serverId, ReorderServerRolesRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
            if (input.RoleIds is null || input.RoleIds.Count > ServerRoleRules.MaxRolesPerServer) return Results.BadRequest(new { message = "Ordem de cargos inválida." });
            var roles = await db.ReorderServerRolesAsync(serverId, input.RoleIds, ct);
            if (roles is null) return Results.Conflict(new { message = "Os cargos mudaram enquanto você reorganizava. Recarregue e tente de novo." });
            await NotifyRolesChanged(serverId, db, realtime, ct);
            return Results.Ok(new { roles });
        });

        app.MapPatch("/api/servers/{serverId:guid}/roles/{roleId:guid}", async (Guid serverId, Guid roleId, UpdateServerRoleRequest input, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
            var values = ServerRoleRules.Normalize(input.Name, input.Color, input.Hoist);
            if (values is null) return Results.BadRequest(new { message = "O cargo precisa de um nome de 1 a 32 caracteres e, se tiver cor, um hexadecimal como #68806e." });
            var role = await db.UpdateServerRoleAsync(serverId, roleId, values, ct);
            if (role is null) return Results.NotFound(new { message = "Cargo não encontrado." });
            await NotifyRolesChanged(serverId, db, realtime, ct);
            return Results.Ok(new { role });
        });

        app.MapDelete("/api/servers/{serverId:guid}/roles/{roleId:guid}", async (Guid serverId, Guid roleId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
            if (!await db.DeleteServerRoleAsync(serverId, roleId, ct)) return Results.NotFound(new { message = "Cargo não encontrado." });
            await NotifyRolesChanged(serverId, db, realtime, ct);
            return Results.NoContent();
        });

        app.MapMethods("/api/servers/{serverId:guid}/members/{memberId:guid}/roles/{roleId:guid}", new[] { "PUT", "DELETE" }, async (Guid serverId, Guid memberId, Guid roleId, AppDatabase db, WorkspaceRealtimeRegistry realtime, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (await RequireRoleManager(serverId, user, db, ct) is { } denied) return denied;
            var found = HttpMethods.IsPut(context.Request.Method)
                ? await db.AssignServerRoleAsync(serverId, memberId, roleId, ct)
                : await db.UnassignServerRoleAsync(serverId, memberId, roleId, ct);
            if (!found) return Results.NotFound(new { message = "Cargo ou membro não encontrado neste servidor." });
            await NotifyRolesChanged(serverId, db, realtime, ct);
            return Results.NoContent();
        });

        return app;
    }

    // Cargos do servidor (tags de membro). Ler: qualquer membro. Gerenciar: o dono ou um administrador
    // (ServerRoleRules.CanManage, mesmo critério do PATCH do perfil). Toda mudança avisa os membros por
    // "roles_changed" no hub de workspace para a lista de membros e as cores do chat se refazerem.
    private static async Task<IResult?> RequireRoleManager(Guid serverId, AppUser user, AppDatabase db, CancellationToken ct)
    {
        var ownerId = await db.GetServerOwnerIdAsync(serverId, ct);
        if (ownerId is null) return Results.NotFound(new { message = "Servidor não encontrado." });
        return ServerRoleRules.CanManage(ownerId.Value, user.Id, user.Role == "admin") ? null : Results.Json(new { message = "Somente o dono do servidor ou um administrador pode gerenciar cargos." }, statusCode: StatusCodes.Status403Forbidden);
    }

    private static async Task NotifyRolesChanged(Guid serverId, AppDatabase db, WorkspaceRealtimeRegistry realtime, CancellationToken ct) =>
        await realtime.PushToUsersAsync(await db.ListServerMemberUserIdsAsync(serverId, ct), "roles_changed", new { serverId });
}

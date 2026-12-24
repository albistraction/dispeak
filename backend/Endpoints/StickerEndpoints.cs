using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Figurinhas do usuário.
internal static class StickerEndpoints
{
    public static WebApplication MapStickerEndpoints(this WebApplication app)
    {
        app.MapGet("/api/stickers", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(new { stickers = await db.ListStickersAsync(user.Id, ct) });
        });

        app.MapPost("/api/stickers", async (CreateStickerRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var name = input.Name?.Trim() ?? "";
            if (name.Length is < 1 or > 60 || !ValidMediaUrl(input.Url)) return Results.BadRequest(new { message = "Nome ou endereço da figurinha inválido." });
            return Results.Created("/api/stickers", new { sticker = await db.CreateStickerAsync(user.Id, name, input.Url.Trim(), ct) });
        });

        app.MapDelete("/api/stickers/{stickerId:guid}", async (Guid stickerId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            return await db.DeleteStickerAsync(stickerId, user.Id, ct) ? Results.NoContent() : Results.NotFound(new { message = "Figurinha não encontrada." });
        });

        return app;
    }
}

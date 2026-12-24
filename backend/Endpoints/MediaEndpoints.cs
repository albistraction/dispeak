using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Mídia do chat: proxy, upload/import para o R2 e buscas em integrações (GIF, YouTube, MyInstants, FilmesJr).
internal static class MediaEndpoints
{
    public static WebApplication MapMediaEndpoints(this WebApplication app)
    {
        app.MapGet("/api/media/proxy", async (string url, AppDatabase db, MediaProxyService media, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            var result = await media.DownloadAsync(url, ct);
            if (result is null) return Results.NotFound(new { message = "Imagem indisponível ou bloqueada por segurança." });
            context.Response.Headers["X-Content-Type-Options"] = "nosniff";
            context.Response.Headers.CacheControl = "private, max-age=300";
            return Results.File(result.Data, result.ContentType);
        });

        // Link de vídeo que redireciona para http://: devolve o endereço HTTPS do mesmo arquivo. Só cabeçalhos; o vídeo não passa
        // por aqui. POST porque o link do catálogo carrega credencial e não pode ir para query string nem log.
        app.MapPost("/api/media/resolve", async (ResolveMediaRequest input, AppDatabase db, SecureMediaResolver resolver, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            var url = await resolver.ResolveAsync(input.Url ?? "", ct);
            return url is null ? Results.NotFound(new { message = "Esse vídeo não tem um endereço seguro que o navegador aceite." }) : Results.Ok(new { url });
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/gifs/search", async (string? q, string? pos, AppDatabase db, GiphyGifService giphy, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!giphy.IsConfigured) return Results.Json(new { message = "Busca de GIFs ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var query = (q ?? "").Trim();
            if (query.Length is < 2 or > 80) return Results.BadRequest(new { message = "Digite entre 2 e 80 caracteres para buscar GIFs." });
            if ((pos?.Length ?? 0) > 200) return Results.BadRequest(new { message = "Paginação inválida." });
            var result = await giphy.SearchAsync(query, pos, ct);
            return result is null ? Results.Json(new { message = "O Giphy não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/gifs/featured", async (AppDatabase db, GiphyGifService giphy, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!giphy.IsConfigured) return Results.Json(new { message = "Busca de GIFs ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var result = await giphy.FeaturedAsync(ct);
            return result is null ? Results.Json(new { message = "O Giphy não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/youtube/search", async (string? q, AppDatabase db, YouTubeSearchService youtube, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!youtube.IsConfigured) return Results.Json(new { message = "Busca de vídeos do YouTube ainda não configurada no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var query = (q ?? "").Trim();
            if (query.Length is < 2 or > 100) return Results.BadRequest(new { message = "Digite entre 2 e 100 caracteres para buscar vídeos." });
            var result = await youtube.SearchAsync(query, ct);
            return result is null ? Results.Json(new { message = "O YouTube não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/myinstants/search", async (string? q, int? page, AppDatabase db, MyInstantsService myInstants, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            var query = (q ?? "").Trim();
            if (query.Length is < 2 or > 80) return Results.BadRequest(new { message = "Digite entre 2 e 80 caracteres para buscar sons." });
            var result = await myInstants.SearchAsync(query, Math.Max(page ?? 1, 1), ct);
            return result is null ? Results.Json(new { message = "Não foi possível buscar sons agora. Tente de novo em um instante." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/myinstants/trending", async (int? page, AppDatabase db, MyInstantsService myInstants, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            var result = await myInstants.TrendingAsync(Math.Max(page ?? 1, 1), ct);
            return result is null ? Results.Json(new { message = "Não foi possível buscar sons agora. Tente de novo em um instante." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/filmesjr/search", async (string? q, AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var query = (q ?? "").Trim();
            if (query.Length is < 2 or > 100) return Results.BadRequest(new { message = "Digite entre 2 e 100 caracteres para buscar no catálogo." });
            var result = await filmes.SearchAsync(query, ct);
            return result is null ? Results.Json(new { message = "O catálogo privado não respondeu à busca." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/filmesjr/featured", async (AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var result = await filmes.BrowseAsync(ct);
            return result is null ? Results.Json(new { message = "O catálogo privado não respondeu." }, statusCode: StatusCodes.Status502BadGateway) : Results.Ok(result);
        }).RequireRateLimiting("media-search");

        app.MapGet("/api/filmesjr/titles/{id}", async (string id, AppDatabase db, FilmesJrCatalogService filmes, HttpContext context, CancellationToken ct) =>
        {
            if (await CurrentUser(context, db, ct) is null) return Results.Unauthorized();
            if (!filmes.IsConfigured) return Results.Json(new { message = "Catálogo privado ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            if (string.IsNullOrWhiteSpace(id) || id.Length > 160) return Results.BadRequest(new { message = "Identificador de título inválido." });
            var title = await filmes.GetTitleAsync(id.Trim(), ct);
            return title is null ? Results.NotFound(new { message = "Título indisponível no catálogo privado." }) : Results.Ok(new { title });
        }).RequireRateLimiting("media-search");

        // "Continuar de onde parou": episódio e minuto por sala da chamada. Metadado de reprodução, nunca mídia; quem conduz
        // a sessão grava a cada ~15 s e ao pausar/trocar/terminar, e quem abre o título lê para retomar.
        app.MapGet("/api/filmesjr/rooms/{roomId:guid}/progress/{titleId}", async (Guid roomId, string titleId, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (FilmesJrProgressRules.Normalize(titleId, null, null, 0, null) is not { } key) return Results.BadRequest(new { message = "Identificador de título inválido." });
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            return Results.Ok(new { progress = await db.GetFilmesJrProgressAsync(roomId, key.TitleId, ct) });
        }).RequireRateLimiting("media-search");

        app.MapPut("/api/filmesjr/rooms/{roomId:guid}/progress/{titleId}", async (Guid roomId, string titleId, FilmesJrProgressRequest request, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (FilmesJrProgressRules.Normalize(titleId, request.SeasonNumber, request.EpisodeNumber, request.PositionSeconds, request.DurationSeconds) is not { } values)
                return Results.BadRequest(new { message = "Progresso inválido: confira título, episódio e posição." });
            if (!await db.CanAccessCallAsync(roomId, user.Id, ct)) return Results.NotFound(new { message = "Chamada não encontrada." });
            return Results.Ok(new { progress = await db.SaveFilmesJrProgressAsync(roomId, user.Id, values, ct) });
        }).RequireRateLimiting("media-search");

        app.MapPost("/api/media/upload", async (IFormFile file, AppDatabase db, CloudflareR2Service storage, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!storage.IsConfigured) return Results.Json(new { message = "Armazenamento R2 ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var stored = await storage.UploadAsync(user.Id, file, ct);
            return stored is null
                ? Results.BadRequest(new { message = "Arquivo inválido. Use imagem ou áudio WebM/Ogg com até 8 MB, ou texto .txt com até 1 MB." })
                : Results.Ok(new { media = stored });
        }).DisableAntiforgery().RequireRateLimiting("media-upload");

        app.MapPost("/api/media/import", async (ImportMediaRequest input, AppDatabase db, MediaProxyService proxy, CloudflareR2Service storage, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (!storage.IsConfigured) return Results.Json(new { message = "Armazenamento R2 ainda não configurado no backend." }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var downloaded = await proxy.DownloadAsync(input.Url ?? "", ct);
            if (downloaded is null) return Results.BadRequest(new { message = "Não foi possível importar essa imagem HTTPS." });
            var stored = await storage.UploadBytesAsync(user.Id, downloaded.Data, ct);
            return stored is null
                ? Results.BadRequest(new { message = "Arquivo inválido. Use PNG, JPEG, GIF, WebP ou AVIF com até 8 MB." })
                : Results.Ok(new { media = stored });
        }).RequireRateLimiting("media-upload");

        return app;
    }
}

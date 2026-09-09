using System.Net;
using System.Text;
using Circulo.Api;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class FilmesJrCatalogServiceTests
{
    [Fact]
    public async Task Sem_configuracao_nao_envia_credenciais_nem_faz_requisicao()
    {
        var handler = new QueueHandler();
        var service = CreateService(handler, new Dictionary<string, string?>());

        var result = await service.SearchAsync("filme", CancellationToken.None);

        Assert.Null(result);
        Assert.False(service.IsConfigured);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Login_fica_no_backend_e_busca_devolve_catalogo_normalizado()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"bearer-secreto","expiresIn":3600}"""),
            Json(HttpStatusCode.OK, """
            {"items":[{"id":"de305d54-75b4-431b-adb2-eb6b9e546014","name":"Meu filme","year":2026,"genres":["Mistério"],"streamingProviderNames":["Biblioteca"],"images":{"backdropUrl":"https://img.example/capa.jpg"},"videoUrl":"https://video.example/filme.mp4","backupVideoUrl":"https://video.example/backup.mp4","durationMinutes":110}]}
            """)
        );
        var service = CreateService(handler, ConfiguredValues());

        var result = await service.SearchAsync("meu filme", CancellationToken.None);

        var title = Assert.Single(result!.Results);
        Assert.Equal("Meu filme", title.Name);
        Assert.Equal("https://img.example/capa.jpg", title.ImageUrl);
        Assert.Equal("https://img.example/capa.jpg", title.BackdropUrl);
        Assert.Equal("Mistério", Assert.Single(title.Genres));
        Assert.Equal("Biblioteca", Assert.Single(title.StreamingProviders));
        Assert.Equal("https://video.example/filme.mp4", Assert.Single(title.Playbacks).Url);
        Assert.Equal("Bearer bearer-secreto", handler.Requests[1].Authorization);
        Assert.Contains("browse/search/meu", handler.Requests[1].Uri);
        Assert.Contains("filme", handler.Requests[1].Uri);
        Assert.Contains("conta@example.com", handler.Requests[0].Body);
    }

    [Fact]
    public async Task Detalhe_de_serie_expande_episodios_com_urls_de_reproducao()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"data":{"access_token":"token"}}"""),
            Json(HttpStatusCode.OK, """
            {"isSeries":true,"movie":null,"series":{"externalId":"de305d54-75b4-431b-adb2-eb6b9e546014","name":"Minha série","seasons":[{"number":2,"episodes":[{"number":3,"name":"O retorno","videoUrl":"https://video.example/t2e3.mp4","durationMinutes":42}]}]}}
            """)
        );
        var service = CreateService(handler, ConfiguredValues());

        var title = await service.GetTitleAsync("de305d54-75b4-431b-adb2-eb6b9e546014", CancellationToken.None);

        Assert.NotNull(title);
        Assert.True(title.IsSeries);
        var episode = Assert.Single(title.Playbacks);
        Assert.Equal("T02 E03 — O retorno", episode.Label);
        Assert.Equal("O retorno", episode.Name);
        Assert.Equal(42, episode.DurationMinutes);
        Assert.Contains("browse/titles/de305d54-75b4-431b-adb2-eb6b9e546014", handler.Requests[1].Uri);
    }

    [Fact]
    public async Task Detalhe_de_serie_unifica_fontes_repetidas_do_mesmo_episodio()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"token"}"""),
            Json(HttpStatusCode.OK, """
            {"isSeries":true,"series":{"externalId":"serie-duplicada","name":"Minha série","seasons":[{"number":1,"episodes":[
              {"number":1,"name":"Piloto","videoUrl":"https://video.example/t1e1-a.mp4","durationMinutes":0},
              {"number":1,"name":"Piloto","videoUrl":"https://video.example/t1e1-b.mp4","durationMinutes":24},
              {"number":2,"name":"Continuação","videoUrl":"https://video.example/t1e2.mp4","durationMinutes":25}
            ]}]}}
            """)
        );
        var service = CreateService(handler, ConfiguredValues());

        var title = await service.GetTitleAsync("serie-duplicada", CancellationToken.None);

        Assert.Equal(2, title!.Playbacks.Count);
        Assert.Equal(1, title.Playbacks[0].EpisodeNumber);
        Assert.Equal("https://video.example/t1e1-a.mp4", title.Playbacks[0].Url);
        Assert.Equal("https://video.example/t1e1-b.mp4", title.Playbacks[0].BackupUrl);
        Assert.Equal(24, title.Playbacks[0].DurationMinutes);
        Assert.Equal(2, title.Playbacks[1].EpisodeNumber);
    }

    [Fact]
    public async Task Detalhe_persistido_recua_do_browse_para_catalogo_quando_id_e_uuid()
    {
        const string id = "de305d54-75b4-431b-adb2-eb6b9e546014";
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"token"}"""),
            Json(HttpStatusCode.NotFound, """{"message":"cache expirado"}"""),
            Json(HttpStatusCode.OK, $$"""{"id":"{{id}}","name":"Título persistido","videoUrl":"https://video.example/persistido.mp4"}""")
        );
        var service = CreateService(handler, ConfiguredValues());

        var title = await service.GetTitleAsync(id, CancellationToken.None);

        Assert.Equal("Título persistido", title!.Name);
        Assert.Contains($"browse/titles/{id}", handler.Requests[1].Uri);
        Assert.Contains($"catalog/titles/{id}", handler.Requests[2].Uri);
    }

    [Fact]
    public async Task Abertura_do_catalogo_carrega_os_primeiros_titulos()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"token"}"""),
            Json(HttpStatusCode.OK, """[{"tagId":42,"name":"Ação","groupName":"Filmes"}]"""),
            Json(HttpStatusCode.OK, """{"items":[{"id":"titulo-1","name":"Em destaque","videoUrl":"https://video.example/destaque.mp4"}]}""")
        );
        var service = CreateService(handler, ConfiguredValues());

        var result = await service.BrowseAsync(CancellationToken.None);

        Assert.Equal("Em destaque", Assert.Single(result!.Results).Name);
        Assert.Contains("browse/genres", handler.Requests[1].Uri);
        Assert.Contains("browse/genres/42/items?page=1&pageSize=18", handler.Requests[2].Uri);
    }

    [Fact]
    public async Task Imagens_relativas_e_sem_protocolo_sao_normalizadas_sem_expor_credenciais()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"token"}"""),
            Json(HttpStatusCode.OK, """[{"tagId":42,"name":"Ação","groupName":"Filmes"}]"""),
            Json(HttpStatusCode.OK, """
            {"items":[
              {"id":"titulo-1","name":"Relativa","images":{"backdropUrl":"assets/relativa.webp"}},
              {"id":"titulo-2","name":"Sem protocolo","images":{"logoBigUrl":"//img.example/poster.webp"}}
            ]}
            """)
        );
        var service = CreateService(handler, ConfiguredValues());

        var result = await service.BrowseAsync(CancellationToken.None);

        Assert.Equal("https://catalog.example/api/assets/relativa.webp", result!.Results[0].ImageUrl);
        Assert.Equal("https://img.example/poster.webp", result.Results[1].ImageUrl);
    }

    [Fact]
    public async Task Falha_da_navegacao_ao_vivo_recua_para_o_catalogo_persistido()
    {
        var handler = new QueueHandler(
            Json(HttpStatusCode.OK, """{"accessToken":"token"}"""),
            Json(HttpStatusCode.BadGateway, """{"message":"indisponível"}"""),
            Json(HttpStatusCode.OK, """{"items":[{"id":"persistido-1","name":"Fallback"}]}""")
        );
        var service = CreateService(handler, ConfiguredValues());

        var result = await service.BrowseAsync(CancellationToken.None);

        Assert.Equal("Fallback", Assert.Single(result!.Results).Name);
        Assert.Contains("catalog/titles?page=1&pageSize=18", handler.Requests[2].Uri);
    }

    private static FilmesJrCatalogService CreateService(QueueHandler handler, Dictionary<string, string?> values)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        return new(new HttpClient(handler), configuration, NullLogger<FilmesJrCatalogService>.Instance);
    }

    private static Dictionary<string, string?> ConfiguredValues() => new()
    {
        ["FILMESJR_API_URL"] = "https://catalog.example/api/",
        ["FILMESJR_EMAIL"] = "conta@example.com",
        ["FILMESJR_PASSWORD"] = "senha"
    };

    private static HttpResponseMessage Json(HttpStatusCode status, string body) => new(status)
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json")
    };

    private sealed class QueueHandler(params HttpResponseMessage[] responses) : HttpMessageHandler
    {
        private readonly Queue<HttpResponseMessage> _responses = new(responses);
        public List<(string Method, string Uri, string? Authorization, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add((
                request.Method.Method,
                request.RequestUri?.ToString() ?? "",
                request.Headers.Authorization?.ToString(),
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken)
            ));
            return _responses.Dequeue();
        }
    }
}

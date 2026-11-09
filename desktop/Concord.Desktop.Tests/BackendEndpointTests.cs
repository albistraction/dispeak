using System.Net;
using System.Net.Http;
using Concord.Desktop.Configuration;
using Xunit;

namespace Concord.Desktop.Tests;

public class BackendEndpointTests
{
    private static readonly Uri WebUrl = new("https://concord.exemplo.dev");

    private sealed class StubHandler : HttpMessageHandler
    {
        private readonly Queue<Func<HttpRequestMessage, HttpResponseMessage>> _responses = new();
        public List<Uri> Requests { get; } = [];
        public StubHandler Then(Func<HttpRequestMessage, HttpResponseMessage> respond) { _responses.Enqueue(respond); return this; }
        public StubHandler ThenJson(string json) => Then(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json") });

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!);
            return Task.FromResult(_responses.Dequeue()(request));
        }
    }

    [Fact]
    public async Task Le_a_url_do_backend_no_frontend_e_memoriza()
    {
        var handler = new StubHandler().ThenJson("""{"apiUrl":"https://api.exemplo.dev","mediaCdnUrl":""}""");
        var endpoint = new BackendEndpoint(new HttpClient(handler), WebUrl, apiUrlOverride: null);

        Assert.Equal(new Uri("https://api.exemplo.dev"), await endpoint.GetAsync(CancellationToken.None));
        Assert.Equal(new Uri("https://api.exemplo.dev"), await endpoint.GetAsync(CancellationToken.None));
        Assert.Equal([new Uri("https://concord.exemplo.dev/__dispeak/config")], handler.Requests);
    }

    [Fact]
    public async Task Frontend_ainda_na_marca_antiga_responde_pelo_caminho_antigo()
    {
        var handler = new StubHandler()
            .Then(_ => new HttpResponseMessage(HttpStatusCode.NotFound))
            .ThenJson("""{"apiUrl":"https://api.exemplo.dev"}""");
        var endpoint = new BackendEndpoint(new HttpClient(handler), WebUrl, apiUrlOverride: null);

        Assert.Equal(new Uri("https://api.exemplo.dev"), await endpoint.GetAsync(CancellationToken.None));
        Assert.Equal([new Uri("https://concord.exemplo.dev/__dispeak/config"), new Uri("https://concord.exemplo.dev/__concord/config")], handler.Requests);
    }

    [Fact]
    public async Task Falha_nao_fica_memorizada_e_a_proxima_chamada_tenta_de_novo()
    {
        var handler = new StubHandler()
            .Then(_ => throw new HttpRequestException("sem rede"))
            .Then(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>", System.Text.Encoding.UTF8, "text/html") })
            .ThenJson("""{"apiUrl":"https://api.exemplo.dev"}""");
        var endpoint = new BackendEndpoint(new HttpClient(handler), WebUrl, apiUrlOverride: null);

        Assert.Null(await endpoint.GetAsync(CancellationToken.None));
        Assert.Null(await endpoint.GetAsync(CancellationToken.None));
        Assert.Equal(new Uri("https://api.exemplo.dev"), await endpoint.GetAsync(CancellationToken.None));
    }

    [Fact]
    public async Task CONCORD_API_URL_tem_prioridade_e_nao_consulta_o_frontend()
    {
        var handler = new StubHandler();
        var endpoint = new BackendEndpoint(new HttpClient(handler), WebUrl, apiUrlOverride: "http://localhost:8080");

        Assert.Equal(new Uri("http://localhost:8080"), await endpoint.GetAsync(CancellationToken.None));
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Resposta_com_url_insegura_e_rejeitada()
    {
        var handler = new StubHandler().ThenJson("""{"apiUrl":"http://api.exemplo.dev"}""");
        var endpoint = new BackendEndpoint(new HttpClient(handler), WebUrl, apiUrlOverride: null);

        Assert.Null(await endpoint.GetAsync(CancellationToken.None));
    }

    [Theory]
    [InlineData("https://api.exemplo.dev", true)]
    [InlineData("https://api.exemplo.dev/", true)]
    [InlineData("http://localhost:8080", true)]
    [InlineData("http://127.0.0.1:8080", true)]
    [InlineData("http://api.exemplo.dev", false)] // http fora do próprio computador
    [InlineData("https://user:senha@api.exemplo.dev", false)] // credencial na URL
    [InlineData("ftp://api.exemplo.dev", false)]
    [InlineData("/api", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void ParseApiUrl_so_aceita_https_ou_http_local(string? value, bool accepted) =>
        Assert.Equal(accepted, BackendEndpoint.ParseApiUrl(value) is not null);
}

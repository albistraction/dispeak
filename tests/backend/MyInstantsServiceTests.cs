using System.Net;
using System.Text;
using Circulo.Api;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

// MyInstants não tem API pública/JSON (o wrapper de terceiro que existia
// antes ficou indisponível) — o serviço lê o HTML renderizado pelo próprio
// myinstants.com. Fixture abaixo é um recorte minimalista da estrutura real
// (confirmada por inspeção direta da página, não documentação de terceiro),
// com nomes de som fictícios — não precisa de HTML completo, só a forma que
// o parser depende de fato.
public class MyInstantsServiceTests
{
    private const string TwoInstantsHtml = """
        <html><body>
        <div id="instants_container">
        <div class="instant">
          <button class="small-button" onclick="play('/media/sounds/som-um.mp3', 'loader-111', 'som-um')" type="button"></button>
          <a href="/en/instant/som-um/" class="instant-link link-secondary">Som Um</a>
        </div>
        <div class="instant">
          <button class="small-button" onclick="play('/media/sounds/som-dois.mp3', 'loader-222', 'som-dois')" type="button"></button>
          <a href="/en/instant/som-dois/" class="instant-link link-secondary">Som &amp; Dois</a>
        </div>
        </div>
        </body></html>
        """;

    [Fact]
    public async Task Search_extrai_id_titulo_e_url_absoluta_do_mp3()
    {
        var handler = new QueueHandler(Html(HttpStatusCode.OK, TwoInstantsHtml));
        var service = CreateService(handler);

        var result = await service.SearchAsync("teste", 1, CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal(2, result!.Results.Count);
        Assert.Equal("som-um", result.Results[0].Id);
        Assert.Equal("Som Um", result.Results[0].Title);
        Assert.Equal("https://www.myinstants.com/media/sounds/som-um.mp3", result.Results[0].Mp3Url);
        // Entidade HTML (&amp;) precisa vir decodificada no título.
        Assert.Equal("Som & Dois", result.Results[1].Title);
        Assert.Contains("en/search/?name=teste&page=1", handler.Requests[0].Uri);
    }

    [Fact]
    public async Task HasNext_eh_verdadeiro_so_quando_a_pagina_vem_cheia()
    {
        var handler = new QueueHandler(Html(HttpStatusCode.OK, TwoInstantsHtml));
        var service = CreateService(handler);

        var result = await service.SearchAsync("teste", 1, CancellationToken.None);

        // Fixture tem só 2 itens — bem abaixo do limiar de página cheia —
        // então não deveria sugerir que existe próxima página.
        Assert.False(result!.HasNext);
    }

    [Fact]
    public async Task Trending_usa_a_rota_de_regiao_fixa_e_preserva_a_pagina_pedida()
    {
        var handler = new QueueHandler(Html(HttpStatusCode.OK, TwoInstantsHtml));
        var service = CreateService(handler);

        var result = await service.TrendingAsync(3, CancellationToken.None);

        Assert.Equal(3, result!.Page);
        Assert.Contains("en/trending/us/?page=3", handler.Requests[0].Uri);
    }

    [Fact]
    public async Task Falha_http_devolve_null_sem_lancar()
    {
        var handler = new QueueHandler(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
        var service = CreateService(handler);

        var result = await service.SearchAsync("teste", 1, CancellationToken.None);

        Assert.Null(result);
    }

    [Fact]
    public async Task Item_sem_botao_de_tocar_ou_sem_titulo_eh_descartado_sem_quebrar_o_resto()
    {
        const string html = """
            <html><body>
            <div class="instant">
              <a href="/en/instant/sem-audio/" class="instant-link link-secondary">Sem áudio</a>
            </div>
            <div class="instant">
              <button class="small-button" onclick="play('/media/sounds/valido.mp3', 'loader-1', 'valido')" type="button"></button>
              <a href="/en/instant/valido/" class="instant-link link-secondary">Válido</a>
            </div>
            </body></html>
            """;
        var handler = new QueueHandler(Html(HttpStatusCode.OK, html));
        var service = CreateService(handler);

        var result = await service.SearchAsync("teste", 1, CancellationToken.None);

        var single = Assert.Single(result!.Results);
        Assert.Equal("Válido", single.Title);
    }

    private static MyInstantsService CreateService(QueueHandler handler) =>
        new(new HttpClient(handler) { BaseAddress = new Uri("https://www.myinstants.com/") }, NullLogger<MyInstantsService>.Instance);

    private static HttpResponseMessage Html(HttpStatusCode status, string body) => new(status)
    {
        Content = new StringContent(body, Encoding.UTF8, "text/html")
    };

    private sealed class QueueHandler(params HttpResponseMessage[] responses) : HttpMessageHandler
    {
        private readonly Queue<HttpResponseMessage> _responses = new(responses);
        public List<(string Method, string Uri)> Requests { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add((request.Method.Method, request.RequestUri?.ToString() ?? ""));
            return Task.FromResult(_responses.Dequeue());
        }
    }
}

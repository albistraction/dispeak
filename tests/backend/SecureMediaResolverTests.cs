using System.Net;
using System.Net.Http.Headers;
using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

// Filme do catálogo dava erro no player e abria no navegador (2026-12-24): o link redireciona para um host só http://.
public class SecureMediaResolverTests
{
    private static readonly IPAddress Origin = IPAddress.Parse("203.0.113.10");
    private static readonly IPAddress Cdn = IPAddress.Parse("203.0.113.20");

    [Fact]
    public async Task Segue_o_redirecionamento_ate_o_endereco_https()
    {
        var web = new FakeWeb { ["http://origem.example/filme.mp4"] = Redirect("https://cdn.example/a.mp4?t=1"), ["https://cdn.example/a.mp4?t=1"] = Video() };
        Assert.Equal("https://cdn.example/a.mp4?t=1", await Resolve(web, "http://origem.example/filme.mp4"));
        Assert.All(web.Requests, request => { Assert.Equal("bytes=0-0", request.Range); Assert.Contains("Mozilla", request.UserAgent); });
    }

    [Fact]
    public async Task Usa_o_nome_do_certificado_quando_e_o_mesmo_servidor()
    {
        var web = new FakeWeb { ["http://origem.example/filme.mp4"] = Redirect("http://no7.cdn.example:80/a.mp4?t=1"), ["http://no7.cdn.example/a.mp4?t=1"] = Video(), ["https://no7.seguro.example/a.mp4?t=1"] = Video() };
        Assert.Equal("https://no7.seguro.example/a.mp4?t=1", await Resolve(web, "http://origem.example/filme.mp4", "outro.seguro.example", "no7.seguro.example"));
    }

    [Theory]
    [InlineData("outro.seguro.example")] // rótulo diferente
    [InlineData("no7.alheio.example")] // outro servidor
    [InlineData("no7.interno.example")] // rede interna
    public async Task Recusa_nome_de_certificado_que_nao_e_o_mesmo_servidor(string name)
    {
        var web = new FakeWeb { ["http://no7.cdn.example/a.mp4"] = Video(), [$"https://{name}/a.mp4"] = Video() };
        Assert.Null(await Resolve(web, "http://no7.cdn.example/a.mp4", name));
        Assert.DoesNotContain(web.Requests, request => request.Url.Contains(name));
    }

    [Theory]
    [InlineData("http://no7.interno.example/a.mp4")]
    [InlineData("file:///etc/passwd")]
    [InlineData("http://usuario:senha@origem.example/a.mp4")]
    [InlineData("nada")]
    public async Task Nao_acessa_rede_interna_nem_endereco_invalido(string url)
    {
        var web = new FakeWeb();
        Assert.Null(await Resolve(web, url));
        Assert.Empty(web.Requests);
    }

    [Fact]
    public async Task Redirecionamento_para_a_rede_interna_e_bloqueado()
    {
        var web = new FakeWeb { ["http://origem.example/a.mp4"] = Redirect("http://no7.interno.example/a.mp4") };
        Assert.Null(await Resolve(web, "http://origem.example/a.mp4"));
        Assert.Single(web.Requests);
    }

    [Fact]
    public async Task Pagina_html_laco_e_erro_nao_viram_video()
    {
        var html = new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>", null, "text/html") };
        Assert.Null(await Resolve(new FakeWeb { ["https://origem.example/a"] = html }, "https://origem.example/a"));
        Assert.Null(await Resolve(new FakeWeb(), "https://origem.example/a"));
        var loop = new FakeWeb { ["https://origem.example/a"] = Redirect("https://origem.example/a") };
        Assert.Null(await Resolve(loop, "https://origem.example/a"));
        Assert.True(loop.Requests.Count <= 6);
    }

    [Theory]
    [InlineData("127.0.0.1", true)]
    [InlineData("10.1.2.3", true)]
    [InlineData("100.64.0.1", true)]
    [InlineData("::ffff:192.168.0.1", true)]
    [InlineData("fd00::1", true)]
    [InlineData("203.0.113.10", false)]
    public void Reconhece_endereco_privado(string address, bool expected) => Assert.Equal(expected, MediaProxyService.IsPrivate(IPAddress.Parse(address)));

    private static Task<string?> Resolve(FakeWeb web, string url, params string[] certificateNames) =>
        new SecureMediaResolver(new HttpClient(web), new FakeProbe(certificateNames)).ResolveAsync(url, CancellationToken.None);

    private static HttpResponseMessage Redirect(string to) => new(HttpStatusCode.Found) { Headers = { Location = new Uri(to) } };
    private static HttpResponseMessage Video() => new(HttpStatusCode.PartialContent) { Content = new ByteArrayContent([0]) { Headers = { ContentType = new MediaTypeHeaderValue("video/mp4") } } };

    private sealed class FakeProbe(string[] names) : MediaHostProbe
    {
        public override Task<IPAddress[]> PublicAddressesAsync(string host, CancellationToken ct) => Task.FromResult<IPAddress[]>(host switch
        {
            "no7.interno.example" => [],
            "no7.cdn.example" or "no7.seguro.example" or "outro.seguro.example" => [Cdn],
            _ => [Origin]
        });
        public override Task<IReadOnlyList<string>> CertificateNamesAsync(string host, IPAddress address, CancellationToken ct) => Task.FromResult<IReadOnlyList<string>>(names);
    }

    private sealed class FakeWeb : HttpMessageHandler
    {
        private readonly Dictionary<string, HttpResponseMessage> _pages = [];
        public List<(string Url, string Range, string UserAgent)> Requests { get; } = [];
        public HttpResponseMessage this[string url] { set => _pages[url] = value; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var url = request.RequestUri!.AbsoluteUri;
            Requests.Add((url, request.Headers.Range?.ToString() ?? "", request.Headers.UserAgent.ToString()));
            return Task.FromResult(_pages.GetValueOrDefault(url) ?? new HttpResponseMessage(HttpStatusCode.NotFound));
        }
    }
}

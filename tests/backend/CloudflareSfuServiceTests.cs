using System.Net;
using System.Text;
using Circulo.Api;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public sealed class CloudflareSfuServiceTests
{
    [Fact]
    public async Task Sem_segredos_nao_chama_a_cloudflare()
    {
        var handler = new RecordingHandler("{}");
        var service = CreateService(handler, []);

        var result = await service.CreateSessionAsync(CancellationToken.None);

        Assert.False(service.IsConfigured);
        Assert.False(result.Success);
        Assert.Equal(503, result.StatusCode);
        Assert.Equal(0, handler.CallCount);
    }

    [Fact]
    public async Task Segredo_fica_no_bearer_server_to_server()
    {
        var handler = new RecordingHandler("{\"sessionId\":\"session-1\"}");
        var service = CreateService(handler, new Dictionary<string, string?>
        {
            ["CLOUDFLARE_SFU_APP_ID"] = "app-123",
            ["CLOUDFLARE_SFU_APP_SECRET"] = "segredo-sfu"
        });

        var result = await service.CreateSessionAsync(CancellationToken.None);

        Assert.True(service.IsConfigured);
        Assert.True(result.Success);
        Assert.Equal("Bearer segredo-sfu", handler.Authorization);
        Assert.EndsWith("/v1/apps/app-123/sessions/new", handler.RequestUri);
        Assert.DoesNotContain("segredo-sfu", result.Body);
    }

    private static CloudflareSfuService CreateService(RecordingHandler handler, Dictionary<string, string?> values)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        var client = new HttpClient(handler) { BaseAddress = new Uri("https://rtc.live.cloudflare.com/") };
        return new(client, configuration, NullLogger<CloudflareSfuService>.Instance);
    }

    private sealed class RecordingHandler(string responseBody) : HttpMessageHandler
    {
        public int CallCount { get; private set; }
        public string? Authorization { get; private set; }
        public string? RequestUri { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            Authorization = request.Headers.Authorization?.ToString();
            RequestUri = request.RequestUri?.ToString();
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, "application/json")
            });
        }
    }
}

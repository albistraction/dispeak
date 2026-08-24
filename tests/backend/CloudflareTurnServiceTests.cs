using System.Net;
using System.Text;
using System.Text.Json;
using Circulo.Api;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Circulo.Api.Tests;

public class CloudflareTurnServiceTests
{
    [Fact]
    public async Task Sem_segredos_nao_faz_requisicao_nem_emite_credenciais()
    {
        var handler = new RecordingHandler("{}");
        var service = CreateService(handler, new Dictionary<string, string?>());

        var result = await service.GetConfigurationAsync(CancellationToken.None);

        Assert.False(result.Configured);
        Assert.Empty(result.IceServers);
        Assert.Null(result.ExpiresAt);
        Assert.Equal(0, handler.CallCount);
    }

    [Fact]
    public async Task Troca_o_token_secreto_por_credenciais_temporarias_sem_devolve_lo()
    {
        const string apiToken = "token-mestre-ultrassecreto";
        const string keyId = "chave-turn-123";
        var response = """
        {
          "iceServers": [
            { "urls": ["stun:stun.cloudflare.com:3478"] },
            {
              "urls": [
                "turn:turn.cloudflare.com:3478?transport=udp",
                "turns:turn.cloudflare.com:443?transport=tcp"
              ],
              "username": "usuario-temporario",
              "credential": "senha-temporaria"
            }
          ]
        }
        """;
        var handler = new RecordingHandler(response);
        var service = CreateService(handler, new Dictionary<string, string?>
        {
            ["CLOUDFLARE_TURN_KEY_ID"] = keyId,
            ["CLOUDFLARE_TURN_API_TOKEN"] = apiToken,
            ["CLOUDFLARE_TURN_TTL_SECONDS"] = "60"
        });

        var result = await service.GetConfigurationAsync(CancellationToken.None);

        Assert.True(result.Configured);
        Assert.Equal(2, result.IceServers.Count);
        Assert.NotNull(result.ExpiresAt);
        Assert.Equal("Bearer token-mestre-ultrassecreto", handler.Authorization);
        Assert.EndsWith($"/v1/turn/keys/{keyId}/credentials/generate-ice-servers", handler.RequestUri);
        Assert.Equal(300, JsonDocument.Parse(handler.RequestBody!).RootElement.GetProperty("ttl").GetInt32());

        var publicPayload = JsonSerializer.Serialize(result);
        Assert.DoesNotContain(apiToken, publicPayload);
        Assert.DoesNotContain(keyId, publicPayload);
        Assert.Contains("usuario-temporario", publicPayload);
    }

    [Fact]
    public async Task Descarta_servidores_que_nao_sejam_da_cloudflare()
    {
        var response = """
        {
          "iceServers": [
            { "urls": ["turn:turn.atacante.example:3478"], "username": "x", "credential": "y" },
            { "urls": ["turn:turn.cloudflare.com:3478?transport=udp"], "username": "u", "credential": "c" }
          ]
        }
        """;
        var handler = new RecordingHandler(response);
        var service = CreateService(handler, new Dictionary<string, string?>
        {
            ["CLOUDFLARE_TURN_KEY_ID"] = "key",
            ["CLOUDFLARE_TURN_API_TOKEN"] = "token"
        });

        var result = await service.GetConfigurationAsync(CancellationToken.None);

        var urls = result.IceServers.SelectMany(server => server.Urls).ToArray();
        Assert.Single(urls);
        Assert.Equal("turn:turn.cloudflare.com:3478?transport=udp", urls[0]);
    }

    private static CloudflareTurnService CreateService(RecordingHandler handler, Dictionary<string, string?> values)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(values).Build();
        var client = new HttpClient(handler) { BaseAddress = new Uri("https://rtc.live.cloudflare.com/") };
        return new(client, configuration, NullLogger<CloudflareTurnService>.Instance);
    }

    private sealed class RecordingHandler(string responseBody) : HttpMessageHandler
    {
        public int CallCount { get; private set; }
        public string? Authorization { get; private set; }
        public string? RequestUri { get; private set; }
        public string? RequestBody { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            Authorization = request.Headers.Authorization?.ToString();
            RequestUri = request.RequestUri?.ToString();
            RequestBody = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseBody, Encoding.UTF8, "application/json")
            };
        }
    }
}

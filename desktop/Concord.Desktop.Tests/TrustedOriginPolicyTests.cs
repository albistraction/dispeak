using Concord.Desktop.Security;
using Xunit;

namespace Concord.Desktop.Tests;

public class TrustedOriginPolicyTests
{
    private readonly TrustedOriginPolicy _policy = new(new Uri("https://frontend-concord-chat-production.up.railway.app"));

    [Theory]
    [InlineData("https://frontend-concord-chat-production.up.railway.app")]
    [InlineData("https://frontend-concord-chat-production.up.railway.app/rooms/abc?x=1")]
    [InlineData("https://frontend-concord-chat-production.up.railway.app:443/")]
    public void IsTrusted_AcceptsExactOriginRegardlessOfPathOrQuery(string url) => Assert.True(_policy.IsTrusted(url));

    [Theory]
    [InlineData("http://frontend-concord-chat-production.up.railway.app")] // esquema diferente
    [InlineData("https://evil-frontend-concord-chat-production.up.railway.app")] // host parecido, prefixo
    [InlineData("https://frontend-concord-chat-production.up.railway.app.evil.com")] // sufixo malicioso
    [InlineData("https://frontend-concord-chat-production.up.railway.app:8443")] // porta diferente
    [InlineData("not-a-url")]
    [InlineData("")]
    [InlineData(null)]
    public void IsTrusted_RejectsAnythingThatIsNotAnExactOriginMatch(string? url) => Assert.False(_policy.IsTrusted(url));

    [Fact]
    public void AllowsMainFrameNavigation_AllowsInitialAboutBlank() =>
        Assert.True(_policy.AllowsMainFrameNavigation("about:blank"));

    [Fact]
    public void AllowsMainFrameNavigation_BlocksExternalNavigation() =>
        Assert.False(_policy.AllowsMainFrameNavigation("https://attacker.example/phishing"));
}

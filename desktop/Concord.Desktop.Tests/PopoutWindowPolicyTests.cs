using Concord.Desktop.Security;
using Concord.Desktop.WebViewHost;
using Xunit;

namespace Concord.Desktop.Tests;

/// <summary>
/// "Abrir em outra janela" (transmissão): só o about:blank da origem confiável, por gesto e com o nome do frontend,
/// vira janela do app; todo o resto continua no navegador padrão ou não abre.
/// </summary>
public class PopoutWindowPolicyTests
{
    private const string Trusted = "https://frontend-concord-chat-production.up.railway.app/app";
    private const string PopoutName = "dispeak-popout-sess-1-stream-2";
    private readonly TrustedOriginPolicy _policy = new(new Uri("https://frontend-concord-chat-production.up.railway.app"));

    [Fact]
    public void Decide_TrustedBlankPopoutByGesture_OpensInApp() =>
        Assert.Equal(NewWindowDecision.InAppPopout, PopoutWindowPolicy.Decide(_policy, "about:blank", Trusted, PopoutName, isUserInitiated: true));

    [Fact]
    public void Decide_AboutBlankIsCaseInsensitive() =>
        Assert.Equal(NewWindowDecision.InAppPopout, PopoutWindowPolicy.Decide(_policy, "ABOUT:BLANK", Trusted, PopoutName, isUserInitiated: true));

    [Theory]
    [InlineData("https://attacker.example/page")] // iframe ou origem hostil
    [InlineData("https://www.youtube.com/embed/abc")] // o player do YouTube não abre janela do app
    [InlineData("http://frontend-concord-chat-production.up.railway.app")] // esquema diferente
    [InlineData(null)]
    public void Decide_BlankFromUntrustedSource_IsDenied(string? source) =>
        Assert.Equal(NewWindowDecision.Deny, PopoutWindowPolicy.Decide(_policy, "about:blank", source, PopoutName, isUserInitiated: true));

    [Fact]
    public void Decide_BlankWithoutGesture_IsDenied() =>
        Assert.Equal(NewWindowDecision.Deny, PopoutWindowPolicy.Decide(_policy, "about:blank", Trusted, PopoutName, isUserInitiated: false));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("_blank")]
    [InlineData("dispeak-popout-")] // só o prefixo
    [InlineData("dispeak-popout-a b")] // espaço
    [InlineData("dispeak-popout-a/../b")]
    [InlineData("concord-popout-abc")]
    public void Decide_BlankWithoutPopoutName_IsDenied(string? name) =>
        Assert.Equal(NewWindowDecision.Deny, PopoutWindowPolicy.Decide(_policy, "about:blank", Trusted, name, isUserInitiated: true));

    [Fact]
    public void Decide_OverlongName_IsDenied() =>
        Assert.Equal(NewWindowDecision.Deny, PopoutWindowPolicy.Decide(_policy, "about:blank", Trusted, PopoutWindowPolicy.NamePrefix + new string('a', PopoutWindowPolicy.MaxNameLength), isUserInitiated: true));

    [Theory]
    [InlineData("https://example.com/artigo")]
    [InlineData("http://example.com")]
    [InlineData("https://frontend-concord-chat-production.up.railway.app/convite/abc")] // mesmo da origem: navegador padrão, como sempre
    public void Decide_HttpLinks_GoToTheDefaultBrowser(string uri) =>
        Assert.Equal(NewWindowDecision.External, PopoutWindowPolicy.Decide(_policy, uri, Trusted, PopoutName, isUserInitiated: true));

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("file:///C:/Windows/win.ini")]
    [InlineData("ms-settings:privacy")]
    [InlineData("data:text/html,<p>oi</p>")]
    [InlineData("")]
    [InlineData(null)]
    public void Decide_NonHttpTargets_AreDenied(string? uri) =>
        Assert.Equal(NewWindowDecision.Deny, PopoutWindowPolicy.Decide(_policy, uri, Trusted, PopoutName, isUserInitiated: true));

    [Theory]
    [InlineData("about:blank", true)]
    [InlineData("https://frontend-concord-chat-production.up.railway.app/", false)] // nem a origem confiável: a janela não vira um segundo app
    [InlineData("https://attacker.example/phishing", false)]
    [InlineData("about:srcdoc", false)]
    [InlineData(null, false)]
    public void AllowsPopoutNavigation_OnlyAboutBlank(string? uri, bool allowed) =>
        Assert.Equal(allowed, PopoutWindowPolicy.AllowsPopoutNavigation(uri));

    [Fact]
    public void ClampSize_UsesRequestedSizeWithinTheWorkArea()
    {
        Assert.Equal((1152d, 648d), PopoutWindowPolicy.ClampSize(true, 1152, 648, 1920, 1040));
        Assert.Equal((1920d, 1040d), PopoutWindowPolicy.ClampSize(true, 4000, 3000, 1920, 1040));
        Assert.Equal((PopoutWindowPolicy.MinWidth, PopoutWindowPolicy.MinHeight), PopoutWindowPolicy.ClampSize(true, 10, 10, 1920, 1040));
        Assert.Equal((PopoutWindowPolicy.DefaultWidth, PopoutWindowPolicy.DefaultHeight), PopoutWindowPolicy.ClampSize(false, 0, 0, 1920, 1040));
    }
}

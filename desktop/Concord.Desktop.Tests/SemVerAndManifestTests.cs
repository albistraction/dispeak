using Concord.Desktop.Updates;
using Xunit;

namespace Concord.Desktop.Tests;

public class SemVerTests
{
    [Theory]
    [InlineData("1.2.3", "1.2.4", true)]
    [InlineData("1.2.3", "1.3.0", true)]
    [InlineData("1.2.3", "2.0.0", true)]
    [InlineData("1.2.3", "1.2.3", false)]
    [InlineData("1.2.4", "1.2.3", false)]
    public void Comparison_OrdersByMajorMinorPatch(string a, string b, bool aIsLessThanB)
    {
        var left = SemVer.Parse(a);
        var right = SemVer.Parse(b);
        Assert.Equal(aIsLessThanB, left < right);
    }

    [Fact]
    public void TryParse_AcceptsLeadingV() => Assert.True(SemVer.TryParse("v1.2.3", out _));

    [Theory]
    [InlineData("")]
    [InlineData("not-a-version")]
    [InlineData("1.2")]
    public void TryParse_RejectsInvalidInput(string text) => Assert.False(SemVer.TryParse(text, out _));
}

public class UpdateManifestTests
{
    private static UpdateManifest Manifest(string version, string minimum = "1.0.0", bool mandatory = false, string? sha = null) =>
        new(version, minimum, "https://example.test/pkg", sha ?? new string('a', 64), mandatory, DateTimeOffset.UtcNow);

    [Fact]
    public void IsNewerThan_TrueWhenManifestVersionIsGreater() =>
        Assert.True(Manifest("1.3.0").IsNewerThan("1.2.9"));

    [Fact]
    public void IsNewerThan_FalseWhenSameOrOlder() =>
        Assert.False(Manifest("1.2.0").IsNewerThan("1.2.0"));

    [Fact]
    public void RequiresUpdateFrom_TrueWhenInstalledIsBelowMinimum() =>
        Assert.True(Manifest("2.0.0", minimum: "1.5.0").RequiresUpdateFrom("1.4.9"));

    [Fact]
    public void RequiresUpdateFrom_FalseWhenInstalledMeetsMinimum() =>
        Assert.False(Manifest("2.0.0", minimum: "1.5.0").RequiresUpdateFrom("1.5.0"));

    [Fact]
    public void IsValidSha256_RejectsWrongLengthOrNonHex()
    {
        Assert.False(Manifest("1.0.0", sha: "abc").IsValidSha256());
        Assert.False(Manifest("1.0.0", sha: new string('z', 64)).IsValidSha256());
        Assert.True(Manifest("1.0.0", sha: new string('f', 64)).IsValidSha256());
    }

    [Fact]
    public void HasValidFeedUrl_AcceptsOnlyAbsoluteHttps()
    {
        Assert.False((Manifest("1.0.0") with { FeedUrl = null }).HasValidFeedUrl());
        Assert.False((Manifest("1.0.0") with { FeedUrl = "http://example.com/feed/" }).HasValidFeedUrl());
        Assert.False((Manifest("1.0.0") with { FeedUrl = "releases/" }).HasValidFeedUrl());
        Assert.True((Manifest("1.0.0") with { FeedUrl = "https://github.com/owner/repo/releases/latest/download/" }).HasValidFeedUrl());
    }

    [Fact]
    public void Manifest_ReadsFeedUrlFromBackendJson()
    {
        const string json = "{\"version\":\"0.7.41\",\"minimumVersion\":\"0.7.41\",\"downloadUrl\":\"https://x/Setup.exe\",\"sha256\":\"" + "ab" + "\",\"mandatory\":false,\"publishedAt\":\"2026-10-26T00:00:00Z\",\"feedUrl\":\"https://feed.example/\"}";
        var manifest = System.Text.Json.JsonSerializer.Deserialize<UpdateManifest>(json)!;
        Assert.Equal("https://feed.example/", manifest.FeedUrl);
        Assert.True(manifest.HasValidFeedUrl());
    }
}

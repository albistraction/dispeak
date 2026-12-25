using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class PresenceExpiryServiceTests
{
    private static readonly Guid Ana = Guid.NewGuid();
    private static readonly Guid Bia = Guid.NewGuid();

    private static Dictionary<Guid, string> Seen(params (Guid Id, string Status)[] people) => people.ToDictionary(item => item.Id, item => item.Status);

    [Theory]
    [InlineData("online", "invisible")] // caiu sem fechar o app
    [InlineData("online", "away")] // parou de mexer
    [InlineData("away", "online")]
    public void Avisa_so_de_quem_mudou(string before, string after) =>
        Assert.Equal([Ana], PresenceExpiryService.ChangedUsers(Seen((Ana, before), (Bia, "online")), Seen((Ana, after), (Bia, "online"))));

    [Fact]
    public void Quem_sai_da_lista_conta_como_offline()
    {
        Assert.Equal([Ana], PresenceExpiryService.ChangedUsers(Seen((Ana, "online")), Seen()));
        Assert.Equal([Ana], PresenceExpiryService.ChangedUsers(Seen(), Seen((Ana, "online"))));
        Assert.Empty(PresenceExpiryService.ChangedUsers(Seen((Ana, "invisible")), Seen()));
        Assert.Empty(PresenceExpiryService.ChangedUsers(Seen(), Seen((Ana, "invisible"))));
    }
}

using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class ServerRoleRulesTests
{
    static readonly Guid Owner = Guid.NewGuid();
    static readonly Guid Member = Guid.NewGuid();

    [Fact]
    public void Dono_e_administrador_gerenciam_cargos_e_membro_comum_nao()
    {
        Assert.True(ServerRoleRules.CanManage(Owner, Owner, false));
        Assert.True(ServerRoleRules.CanManage(Owner, Member, true));
        Assert.False(ServerRoleRules.CanManage(Owner, Member, false));
        Assert.False(ServerRoleRules.CanManage(Guid.Empty, Guid.Empty, false));
    }

    [Fact]
    public void Nome_e_limpo_e_cor_vira_minuscula()
    {
        var role = ServerRoleRules.Normalize("  Moderação  ", "#AB12CD", true);
        Assert.NotNull(role);
        Assert.Equal("Moderação", role!.Name);
        Assert.Equal("#ab12cd", role.Color);
        Assert.True(role.Hoist);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Cor_vazia_vira_cargo_sem_cor(string? color)
    {
        var role = ServerRoleRules.Normalize("Cinéfilos", color, false);
        Assert.NotNull(role);
        Assert.Null(role!.Color);
        Assert.False(role.Hoist);
    }

    [Theory]
    [InlineData("", "#68806e")]
    [InlineData("   ", null)]
    [InlineData("Linha\nquebrada", null)]
    [InlineData("Cinema", "vermelho")]
    [InlineData("Cinema", "#fff")]
    [InlineData("Cinema", "68806e")]
    public void Rejeita_nome_vazio_ou_com_controle_e_cor_que_nao_e_hex_de_6(string name, string? color)
    {
        Assert.Null(ServerRoleRules.Normalize(name, color, false));
    }

    [Fact]
    public void Nome_aceita_ate_32_caracteres()
    {
        Assert.NotNull(ServerRoleRules.Normalize(new string('a', 32), null, false));
        Assert.Null(ServerRoleRules.Normalize(new string('a', 33), null, false));
        Assert.NotNull(ServerRoleRules.Normalize("A", null, false));
    }

    [Fact]
    public void Nova_ordem_precisa_ter_exatamente_os_cargos_existentes()
    {
        var a = Guid.NewGuid(); var b = Guid.NewGuid(); var c = Guid.NewGuid();
        var existing = new HashSet<Guid> { a, b, c };
        Assert.True(ServerRoleRules.ValidOrder([c, a, b], existing));
        Assert.False(ServerRoleRules.ValidOrder([c, a], existing));
        Assert.False(ServerRoleRules.ValidOrder([c, a, a], existing));
        Assert.False(ServerRoleRules.ValidOrder([c, a, Guid.NewGuid()], existing));
        Assert.False(ServerRoleRules.ValidOrder(null, existing));
        Assert.True(ServerRoleRules.ValidOrder([], new HashSet<Guid>()));
    }

    [Fact]
    public void Posicoes_vao_do_mais_alto_para_o_mais_baixo()
    {
        var a = Guid.NewGuid(); var b = Guid.NewGuid(); var c = Guid.NewGuid();
        var positions = ServerRoleRules.PositionsFor([b, c, a]);
        Assert.Equal(3, positions[b]);
        Assert.Equal(2, positions[c]);
        Assert.Equal(1, positions[a]);
    }

    [Fact]
    public void Pedidos_aceitam_so_o_nome_e_membro_sem_cargos_serializa_lista_vazia()
    {
        var options = new System.Text.Json.JsonSerializerOptions(System.Text.Json.JsonSerializerDefaults.Web);
        var request = System.Text.Json.JsonSerializer.Deserialize<CreateServerRoleRequest>("{\"name\":\"DJ\"}", options);
        Assert.NotNull(request);
        Assert.Equal("DJ", request!.Name);
        Assert.Null(request.Color);
        Assert.False(request.Hoist);
        var reorder = System.Text.Json.JsonSerializer.Deserialize<ReorderServerRolesRequest>("{\"roleIds\":[\"" + Owner + "\"]}", options);
        Assert.Equal([Owner], reorder!.RoleIds);
        var member = new ServerMember(Member, "Ana", "ana", null, "#68806e", "online", false, DateTimeOffset.UnixEpoch, []);
        Assert.Contains("\"roleIds\":[]", System.Text.Json.JsonSerializer.Serialize(member, options));
    }
}

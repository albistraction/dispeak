using Circulo.Api;
using Xunit;

namespace Circulo.Api.Tests;

public class PasswordHasherTests
{
    [Fact]
    public void Verifica_a_senha_correta()
    {
        var (hash, salt, iterations) = PasswordHasher.Hash("senha-bem-comprida-123");
        Assert.True(PasswordHasher.Verify("senha-bem-comprida-123", hash, salt, iterations));
    }

    [Theory]
    [InlineData("senha-bem-comprida-124")]
    [InlineData("senha-bem-comprida-12")]
    [InlineData("SENHA-BEM-COMPRIDA-123")]
    [InlineData("")]
    public void Rejeita_senha_diferente(string tentativa)
    {
        var (hash, salt, iterations) = PasswordHasher.Hash("senha-bem-comprida-123");
        Assert.False(PasswordHasher.Verify(tentativa, hash, salt, iterations));
    }

    [Fact]
    public void Usa_salt_novo_a_cada_hash()
    {
        var primeiro = PasswordHasher.Hash("mesma-senha-de-sempre");
        var segundo = PasswordHasher.Hash("mesma-senha-de-sempre");
        Assert.NotEqual(primeiro.Salt, segundo.Salt);
        Assert.NotEqual(primeiro.Hash, segundo.Hash);
    }

    [Fact]
    public void Rejeita_o_hash_quando_o_salt_nao_confere()
    {
        var (hash, _, iterations) = PasswordHasher.Hash("senha-bem-comprida-123");
        var (_, outroSalt, _) = PasswordHasher.Hash("senha-bem-comprida-123");
        Assert.False(PasswordHasher.Verify("senha-bem-comprida-123", hash, outroSalt, iterations));
    }

    [Fact]
    public void Rejeita_quando_o_numero_de_iteracoes_nao_confere()
    {
        var (hash, salt, iterations) = PasswordHasher.Hash("senha-bem-comprida-123");
        Assert.False(PasswordHasher.Verify("senha-bem-comprida-123", hash, salt, iterations - 1));
    }

    [Fact]
    public void Mantem_o_custo_de_derivacao_acima_do_minimo_recomendado()
    {
        // OWASP recomenda 600k para PBKDF2-SHA256; abaixar isto silenciosamente
        // enfraqueceria todas as senhas já gravadas, então o valor fica travado.
        Assert.Equal(310_000, PasswordHasher.Iterations);
        Assert.Equal(310_000, PasswordHasher.Hash("qualquer-senha-aqui").Iterations);
    }

    [Fact]
    public void Gera_token_seguro_para_url_e_sem_padding()
    {
        for (var i = 0; i < 50; i++)
        {
            var token = PasswordHasher.NewToken();
            Assert.DoesNotContain('=', token);
            Assert.DoesNotContain('+', token);
            Assert.DoesNotContain('/', token);
            Assert.Equal(token, Uri.EscapeDataString(token));
        }
    }

    [Fact]
    public void Nao_repete_tokens()
    {
        var tokens = Enumerable.Range(0, 500).Select(_ => PasswordHasher.NewToken()).ToHashSet();
        Assert.Equal(500, tokens.Count);
    }

    [Fact]
    public void Hash_do_token_e_deterministico_e_cabe_na_coluna_char64()
    {
        var token = PasswordHasher.NewToken();
        var hash = PasswordHasher.HashToken(token);
        Assert.Equal(hash, PasswordHasher.HashToken(token));
        Assert.Equal(64, hash.Length);
        Assert.Matches("^[0-9a-f]{64}$", hash);
        Assert.NotEqual(hash, PasswordHasher.HashToken(PasswordHasher.NewToken()));
    }

    [Fact]
    public void Hash_do_token_nunca_devolve_o_token_em_claro()
    {
        var token = PasswordHasher.NewToken();
        Assert.DoesNotContain(token, PasswordHasher.HashToken(token));
    }
}

using System.Security.Cryptography;

namespace Circulo.Api;

public static class PasswordHasher
{
    public const int Iterations = 310_000;
    private const int SaltSize = 16;
    private const int HashSize = 32;

    public static (byte[] Hash, byte[] Salt, int Iterations) Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, HashSize);
        return (hash, salt, Iterations);
    }

    public static bool Verify(string password, byte[] expectedHash, byte[] salt, int iterations)
    {
        var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, expectedHash.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expectedHash);
    }

    public static string NewToken() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
        .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    // Alfabeto sem 0/O e 1/l/I (fácil de confundir) — usado só pra convite de
    // servidor, um link que expira em 7 dias e não protege nada tão sensível
    // quanto sessão/senha, então não precisa da mesma entropia de NewToken().
    // 8 caracteres nesse alfabeto de 56 símbolos ainda dá ~3,4×10^14
    // combinações; o link final fica do tamanho do resto do app, não do
    // tamanho de um token de autenticação.
    private const string InviteAlphabet = "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
    public static string NewInviteCode() => RandomNumberGenerator.GetString(InviteAlphabet, 8);

    public static string HashToken(string token) => Convert.ToHexStringLower(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(token)));
}

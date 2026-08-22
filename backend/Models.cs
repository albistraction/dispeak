namespace Circulo.Api;

public sealed record RegisterRequest(string DisplayName, string Email, string Password);
public sealed record LoginRequest(string Email, string Password);
public sealed record ApproveRequest(Guid UserId);

public sealed record AppUser(
    Guid Id,
    string DisplayName,
    string Email,
    string Role,
    string Status,
    DateTimeOffset CreatedAt
);

public sealed record StoredUser(
    AppUser User,
    byte[] PasswordHash,
    byte[] PasswordSalt,
    int PasswordIterations
);

public sealed record RegistrationResult(AppUser User, string? ApprovalToken, bool Created);

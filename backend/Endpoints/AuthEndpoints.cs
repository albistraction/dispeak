using System.ComponentModel.DataAnnotations;
using static Circulo.Api.EndpointSupport;

namespace Circulo.Api;

// Cadastro, login, recuperação de senha e sessão.
internal static class AuthEndpoints
{
    public static WebApplication MapAuthEndpoints(this WebApplication app)
    {
        app.MapPost("/api/auth/register", async (RegisterRequest input, AppDatabase db, EmailSender emailSender, HttpContext context, CancellationToken ct) =>
        {
            var name = input.DisplayName?.Trim() ?? "";
            var username = input.Username?.Trim().TrimStart('@').ToLowerInvariant() ?? "";
            var address = input.Email?.Trim().ToLowerInvariant() ?? "";
            if (name.Length is < 2 or > 80) return Results.BadRequest(new { message = "Nome inválido." });
            if (!ValidUsername(username)) return Results.BadRequest(new { message = "O nome de usuário deve ter de 3 a 32 caracteres e usar apenas letras, números, ponto, hífen ou sublinhado." });
            if (!new EmailAddressAttribute().IsValid(address)) return Results.BadRequest(new { message = "E-mail inválido." });
            if (input.Password is null || input.Password.Length < 12 || input.Password.Length > 128) return Results.BadRequest(new { message = "A senha deve ter entre 12 e 128 caracteres." });

            if (!await db.IsUsernameAvailableAsync(username, ct)) return Results.Conflict(new { message = "Este @nome já está em uso." });
            RegistrationResult result;
            try { result = await db.RegisterAsync(new RegisterRequest(name, username, address, input.Password), ct); }
            catch (Npgsql.PostgresException error) when (error.SqlState == Npgsql.PostgresErrorCodes.UniqueViolation && error.ConstraintName == "idx_users_username_unique")
            { return Results.Conflict(new { message = "Este @nome já está em uso." }); }
            if (!result.Created) return Results.Conflict(new { message = "Este e-mail já possui uma conta." });

            if (result.User.Role == "admin")
            {
                var session = await db.CreateSessionAsync(result.User.Id, ct);
                SetSessionCookie(context, session.Token, session.Expires);
                return Results.Created("/api/auth/me", new { status = "approved", isFirstAdmin = true, user = PublicUser(result.User) });
            }

            var adminEmail = await db.GetAdminEmailAsync(ct);
            var emailSent = adminEmail is not null && result.ApprovalToken is not null && await emailSender.SendApprovalAsync(adminEmail, result.User, result.ApprovalToken, ct);
            return Results.Accepted(value: new { status = "pending", emailSent, message = "Pedido enviado ao administrador." });
        }).RequireRateLimiting("auth");

        app.MapPost("/api/auth/login", async (LoginRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var email = input.Email?.Trim().ToLowerInvariant() ?? "";
            var stored = await db.FindByEmailAsync(email, ct);
            if (stored is null || !PasswordHasher.Verify(input.Password ?? "", stored.PasswordHash, stored.PasswordSalt, stored.PasswordIterations))
                return Results.Unauthorized();
            if (stored.User.Status == "pending") return Results.Json(new { message = "Sua conta ainda aguarda aprovação." }, statusCode: 403);
            if (stored.User.Status != "approved") return Results.Json(new { message = "Conta desativada." }, statusCode: 403);
            var session = await db.CreateSessionAsync(stored.User.Id, ct);
            SetSessionCookie(context, session.Token, session.Expires);
            return Results.Ok(new { user = PublicUser(stored.User) });
        }).RequireRateLimiting("auth");

        app.MapPost("/api/auth/forgot-password", async (ForgotPasswordRequest input, AppDatabase db, EmailSender emailSender, IHostEnvironment environment, CancellationToken ct) =>
        {
            var email = input.Email?.Trim().ToLowerInvariant() ?? "";
            if (!new EmailAddressAttribute().IsValid(email)) return Results.BadRequest(new { message = "E-mail inválido." });
            if (!emailSender.IsPasswordResetConfigured)
                return Results.Json(new
                {
                    message = environment.IsDevelopment()
                        ? "Envio de e-mail não configurado neste ambiente. Defina RESEND_API_KEY, EMAIL_FROM e FRONTEND_URL no backend e reinicie o serviço."
                        : "Recuperação por e-mail indisponível no momento. Tente novamente mais tarde."
                }, statusCode: StatusCodes.Status503ServiceUnavailable);
            var delivery = await db.CreatePasswordResetTokenAsync(email, ct);
            if (delivery is not null)
            {
                try { await emailSender.SendPasswordResetAsync(delivery, ct); }
                catch (Exception error) { app.Logger.LogError(error, "Falha ao entregar recuperação de senha."); }
            }
            return Results.Accepted(value: new { message = "Se existir uma conta aprovada com esse e-mail, enviaremos um link para redefinir a senha." });
        }).RequireRateLimiting("password-reset-request");

        app.MapPost("/api/auth/reset-password", async (ResetPasswordRequest input, AppDatabase db, CancellationToken ct) =>
        {
            var token = input.Token?.Trim() ?? "";
            if (token.Length is < 32 or > 256) return Results.BadRequest(new { message = "O link de recuperação é inválido ou expirou." });
            if (input.Password is null || input.Password.Length < 12 || input.Password.Length > 128)
                return Results.BadRequest(new { message = "A senha deve ter entre 12 e 128 caracteres." });
            return await db.ResetPasswordAsync(token, input.Password, ct)
                ? Results.Ok(new { message = "Senha redefinida. Entre novamente em todos os seus dispositivos." })
                : Results.BadRequest(new { message = "O link de recuperação é inválido, expirou ou já foi usado." });
        }).RequireRateLimiting("auth");

        // Troca de senha de quem já está logado: exige a senha atual e encerra as outras sessões; esta continua.
        app.MapPost("/api/auth/change-password", async (ChangePasswordRequest input, AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            if (input.NewPassword is null || input.NewPassword.Length < 12 || input.NewPassword.Length > 128)
                return Results.BadRequest(new { message = "A senha deve ter entre 12 e 128 caracteres." });
            var stored = await db.FindByEmailAsync(user.Email, ct);
            // 400 e não 401: a sessão é válida, só a senha digitada está errada.
            if (stored is null || !PasswordHasher.Verify(input.CurrentPassword ?? "", stored.PasswordHash, stored.PasswordSalt, stored.PasswordIterations))
                return Results.BadRequest(new { message = "A senha atual está incorreta." });
            await db.ChangePasswordAsync(user.Id, input.NewPassword, context.Request.Cookies["circulo_session"]!, ct);
            return Results.NoContent();
        }).RequireRateLimiting("auth");

        app.MapPost("/api/auth/logout", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            if (context.Request.Cookies.TryGetValue("circulo_session", out var token)) await db.DeleteSessionAsync(token, ct);
            context.Response.Cookies.Delete("circulo_session", CookieOptions(context));
            return Results.NoContent();
        });

        // "Sair de todos os dispositivos" — recurso de segurança que faltava (ver
        // docs/agent-index/unresolved.md item 8). Apaga toda sessão do usuário,
        // inclusive a atual: quem pedir precisa logar de novo na própria aba também
        // — é a expectativa de quem usa esse botão (ex.: suspeita de conta comprometida).
        app.MapPost("/api/auth/logout-all", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            if (user is null) return Results.Unauthorized();
            var removed = await db.DeleteAllSessionsForUserAsync(user.Id, exceptToken: null, ct);
            context.Response.Cookies.Delete("circulo_session", CookieOptions(context));
            return Results.Ok(new { sessionsRemoved = removed });
        }).RequireRateLimiting("auth");

        app.MapGet("/api/auth/me", async (AppDatabase db, HttpContext context, CancellationToken ct) =>
        {
            var user = await CurrentUser(context, db, ct);
            return user is null ? Results.Unauthorized() : Results.Ok(new { user = PublicUser(user) });
        });

        return app;
    }
}

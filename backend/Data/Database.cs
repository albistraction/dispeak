using System.Data;
using Npgsql;

namespace Circulo.Api;

public sealed partial class AppDatabase : IAsyncDisposable
{
    private readonly NpgsqlDataSource _dataSource;

    public AppDatabase(IConfiguration configuration)
    {
        var raw = configuration["DATABASE_URL"] ?? throw new InvalidOperationException("DATABASE_URL não configurada.");
        _dataSource = NpgsqlDataSource.Create(ToConnectionString(raw));
    }

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        var statements = new[]
        {
            """
            CREATE TABLE IF NOT EXISTS users (
                id uuid PRIMARY KEY,
                display_name varchar(80) NOT NULL,
                email varchar(320) NOT NULL UNIQUE,
                password_hash bytea NOT NULL,
                password_salt bytea NOT NULL,
                password_iterations integer NOT NULL,
                role varchar(20) NOT NULL CHECK (role IN ('admin','member')),
                status varchar(20) NOT NULL CHECK (status IN ('approved','pending','disabled')),
                created_at timestamptz NOT NULL DEFAULT now(),
                approved_at timestamptz NULL
            )
            """,
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url varchar(2048) NULL",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_url varchar(2048) NULL",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS bio varchar(280) NULL",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS accent_color varchar(7) NOT NULL DEFAULT '#68806e'",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS username varchar(32) NULL",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS presence_status varchar(20) NOT NULL DEFAULT 'online'",
            """
            WITH candidates AS (
                SELECT id,
                  trim(both '_' from left(regexp_replace(lower(display_name),'[^a-z0-9._-]+','_','g'),32)) AS candidate
                FROM users WHERE username IS NULL
            ), ranked AS (
                SELECT id,candidate,row_number() OVER (PARTITION BY candidate ORDER BY id) AS position FROM candidates
            )
            UPDATE users u SET username=CASE
              WHEN length(r.candidate)>=3 AND r.position=1 THEN r.candidate
              WHEN length(r.candidate)>=3 THEN left(r.candidate,25) || '_' || substr(replace(u.id::text,'-',''),1,6)
              ELSE 'user_' || substr(replace(u.id::text,'-',''),1,12)
            END FROM ranked r WHERE u.id=r.id
            """,
            "ALTER TABLE users ALTER COLUMN username SET NOT NULL",
            "DROP INDEX IF EXISTS idx_users_display_name_unique",
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique ON users(lower(username))",
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash char(64) PRIMARY KEY,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at timestamptz NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS approval_tokens (
                token_hash char(64) PRIMARY KEY,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at timestamptz NOT NULL,
                used_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_users_status ON users(status)",
            "CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)",
            "CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)",
            "CREATE INDEX IF NOT EXISTS idx_approval_tokens_user_id ON approval_tokens(user_id)"
            ,
            """
            CREATE TABLE IF NOT EXISTS community_servers (
                id uuid PRIMARY KEY,
                name varchar(60) NOT NULL,
                owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "ALTER TABLE community_servers ADD COLUMN IF NOT EXISTS description varchar(280) NULL",
            "ALTER TABLE community_servers ADD COLUMN IF NOT EXISTS icon_url varchar(2048) NULL",
            "ALTER TABLE community_servers ADD COLUMN IF NOT EXISTS banner_url varchar(2048) NULL",
            "ALTER TABLE community_servers ADD COLUMN IF NOT EXISTS accent_color varchar(7) NOT NULL DEFAULT '#68806e'",
            """
            CREATE TABLE IF NOT EXISTS server_members (
                server_id uuid NOT NULL REFERENCES community_servers(id) ON DELETE CASCADE,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                joined_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (server_id, user_id)
            )
            """,
            "INSERT INTO server_members(server_id,user_id) SELECT id,owner_id FROM community_servers ON CONFLICT DO NOTHING",
            """
            CREATE TABLE IF NOT EXISTS server_invites (
                token_hash char(64) PRIMARY KEY,
                server_id uuid NOT NULL REFERENCES community_servers(id) ON DELETE CASCADE,
                created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at timestamptz NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS community_channels (
                id uuid PRIMARY KEY,
                server_id uuid NOT NULL REFERENCES community_servers(id) ON DELETE CASCADE,
                name varchar(60) NOT NULL,
                kind varchar(10) NOT NULL CHECK (kind IN ('text','voice')),
                created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL DEFAULT now(),
                UNIQUE(server_id, name, kind)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS channel_messages (
                id uuid PRIMARY KEY,
                channel_id uuid NOT NULL REFERENCES community_channels(id) ON DELETE CASCADE,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                body varchar(1000) NOT NULL,
                media_url varchar(2048) NULL,
                media_kind varchar(20) NULL,
                edited_at timestamptz NULL,
                reply_to_message_id uuid NULL REFERENCES channel_messages(id) ON DELETE SET NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "ALTER TABLE channel_messages ADD COLUMN IF NOT EXISTS media_url varchar(2048) NULL",
            "ALTER TABLE channel_messages ADD COLUMN IF NOT EXISTS media_kind varchar(20) NULL",
            "ALTER TABLE channel_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL",
            "ALTER TABLE channel_messages ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL REFERENCES channel_messages(id) ON DELETE SET NULL",
            """
            CREATE TABLE IF NOT EXISTS direct_conversations (
                id uuid PRIMARY KEY,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS friend_requests (
                id uuid PRIMARY KEY,
                sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                receiver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                status varchar(20) NOT NULL CHECK (status IN ('pending','accepted','rejected')),
                created_at timestamptz NOT NULL DEFAULT now(),
                responded_at timestamptz NULL,
                CHECK (sender_id <> receiver_id)
            )
            """,
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_pair ON friend_requests(LEAST(sender_id::text,receiver_id::text),GREATEST(sender_id::text,receiver_id::text)) WHERE status IN ('pending','accepted')",
            """
            CREATE TABLE IF NOT EXISTS direct_participants (
                conversation_id uuid NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                joined_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (conversation_id, user_id)
            )
            """,
            """
            INSERT INTO friend_requests(id,sender_id,receiver_id,status,created_at,responded_at)
            SELECT gen_random_uuid(), MIN(p.user_id::text)::uuid, MAX(p.user_id::text)::uuid, 'accepted', MIN(p.joined_at), MIN(p.joined_at)
            FROM direct_participants p GROUP BY p.conversation_id HAVING count(*)=2
            ON CONFLICT DO NOTHING
            """,
            """
            CREATE TABLE IF NOT EXISTS direct_messages (
                id uuid PRIMARY KEY,
                conversation_id uuid NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                body varchar(1000) NOT NULL DEFAULT '',
                media_url varchar(2048) NULL,
                media_kind varchar(20) NULL,
                edited_at timestamptz NULL,
                reply_to_message_id uuid NULL REFERENCES direct_messages(id) ON DELETE SET NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL",
            "ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL REFERENCES direct_messages(id) ON DELETE SET NULL",
            """
            CREATE TABLE IF NOT EXISTS chat_mentions (
                id uuid PRIMARY KEY,
                recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                sender_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                channel_message_id uuid NULL REFERENCES channel_messages(id) ON DELETE CASCADE,
                direct_message_id uuid NULL REFERENCES direct_messages(id) ON DELETE CASCADE,
                created_at timestamptz NOT NULL DEFAULT now(),
                read_at timestamptz NULL,
                CHECK (num_nonnulls(channel_message_id, direct_message_id) = 1),
                UNIQUE (recipient_user_id, channel_message_id),
                UNIQUE (recipient_user_id, direct_message_id)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS private_calls (
                id uuid PRIMARY KEY,
                conversation_id uuid NOT NULL REFERENCES direct_conversations(id) ON DELETE CASCADE,
                caller_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                callee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                status varchar(20) NOT NULL CHECK (status IN ('ringing','accepted','rejected','ended')),
                created_at timestamptz NOT NULL DEFAULT now(),
                answered_at timestamptz NULL,
                ended_at timestamptz NULL,
                CHECK (caller_id <> callee_id)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS user_stickers (
                id uuid PRIMARY KEY,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name varchar(60) NOT NULL,
                url varchar(2048) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS message_reactions (
                id uuid PRIMARY KEY,
                channel_message_id uuid NULL REFERENCES channel_messages(id) ON DELETE CASCADE,
                direct_message_id uuid NULL REFERENCES direct_messages(id) ON DELETE CASCADE,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                kind varchar(10) NOT NULL CHECK (kind IN ('emoji','sticker')),
                value varchar(2048) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                CHECK (num_nonnulls(channel_message_id, direct_message_id) = 1),
                UNIQUE (user_id, channel_message_id, kind, value),
                UNIQUE (user_id, direct_message_id, kind, value)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS voice_presence (
                user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                channel_id uuid NOT NULL REFERENCES community_channels(id) ON DELETE CASCADE,
                level smallint NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 100),
                muted boolean NOT NULL DEFAULT false,
                output_muted boolean NOT NULL DEFAULT false,
                screen_sharing boolean NOT NULL DEFAULT false,
                sync_session boolean NOT NULL DEFAULT false,
                sync_session_conductor boolean NOT NULL DEFAULT false,
                joined_at timestamptz NOT NULL DEFAULT now(),
                last_seen timestamptz NOT NULL DEFAULT now()
            )
            """,
            "ALTER TABLE voice_presence ADD COLUMN IF NOT EXISTS output_muted boolean NOT NULL DEFAULT false",
            "ALTER TABLE voice_presence ADD COLUMN IF NOT EXISTS screen_sharing boolean NOT NULL DEFAULT false",
            "ALTER TABLE voice_presence ADD COLUMN IF NOT EXISTS sync_session boolean NOT NULL DEFAULT false",
            "ALTER TABLE voice_presence ADD COLUMN IF NOT EXISTS sync_session_conductor boolean NOT NULL DEFAULT false",
            "CREATE INDEX IF NOT EXISTS idx_channels_server ON community_channels(server_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_server_members_user ON server_members(user_id, joined_at)",
            "CREATE INDEX IF NOT EXISTS idx_server_invites_server ON server_invites(server_id, expires_at)",
            "CREATE INDEX IF NOT EXISTS idx_friend_requests_receiver ON friend_requests(receiver_id, status, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_messages_channel ON channel_messages(channel_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS idx_messages_reply ON channel_messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL",
            "CREATE INDEX IF NOT EXISTS idx_direct_participant_user ON direct_participants(user_id, joined_at)",
            "CREATE INDEX IF NOT EXISTS idx_direct_messages_conversation ON direct_messages(conversation_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS idx_direct_messages_reply ON direct_messages(reply_to_message_id) WHERE reply_to_message_id IS NOT NULL",
            "CREATE INDEX IF NOT EXISTS idx_chat_mentions_recipient ON chat_mentions(recipient_user_id, read_at, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS idx_private_calls_participants ON private_calls(caller_id, callee_id, status, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS idx_user_stickers_user ON user_stickers(user_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_reactions_channel_message ON message_reactions(channel_message_id, created_at) WHERE channel_message_id IS NOT NULL",
            "CREATE INDEX IF NOT EXISTS idx_reactions_direct_message ON message_reactions(direct_message_id, created_at) WHERE direct_message_id IS NOT NULL",
            "CREATE INDEX IF NOT EXISTS idx_voice_presence_channel ON voice_presence(channel_id, last_seen DESC)",
            """
            CREATE TABLE IF NOT EXISTS user_presence_sessions (
                session_id uuid PRIMARY KEY,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                last_activity_at timestamptz NOT NULL,
                last_seen timestamptz NOT NULL DEFAULT now(),
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_user_presence_sessions_user ON user_presence_sessions(user_id, last_seen DESC)",
            "CREATE INDEX IF NOT EXISTS idx_user_presence_sessions_expiry ON user_presence_sessions(last_seen)",
            """
            CREATE OR REPLACE VIEW effective_user_presence AS
            SELECT u.id AS user_id,
              CASE
                WHEN u.presence_status='invisible' THEN 'invisible'
                WHEN NOT EXISTS (
                  SELECT 1 FROM user_presence_sessions ps
                  WHERE ps.user_id=u.id AND ps.last_seen >= now() - interval '90 seconds'
                ) THEN 'invisible'
                WHEN u.presence_status IN ('away','busy','do_not_disturb') THEN u.presence_status
                WHEN EXISTS (
                  SELECT 1 FROM user_presence_sessions ps
                  WHERE ps.user_id=u.id
                    AND ps.last_seen >= now() - interval '90 seconds'
                    AND ps.last_activity_at >= now() - interval '5 minutes'
                ) THEN 'online'
                ELSE 'away'
              END AS presence_status
            FROM users u
            """,
            """
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                token_hash char(64) PRIMARY KEY,
                user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at timestamptz NOT NULL,
                used_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id, created_at DESC)",
            "CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expiry ON password_reset_tokens(expires_at)",
            """
            CREATE TABLE IF NOT EXISTS server_roles (
                id uuid PRIMARY KEY,
                server_id uuid NOT NULL REFERENCES community_servers(id) ON DELETE CASCADE,
                name varchar(32) NOT NULL,
                color varchar(7) NULL,
                position integer NOT NULL DEFAULT 0,
                hoist boolean NOT NULL DEFAULT false,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS server_member_roles (
                server_id uuid NOT NULL,
                user_id uuid NOT NULL,
                role_id uuid NOT NULL REFERENCES server_roles(id) ON DELETE CASCADE,
                assigned_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (role_id, user_id),
                FOREIGN KEY (server_id, user_id) REFERENCES server_members(server_id, user_id) ON DELETE CASCADE
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_server_roles_server ON server_roles(server_id, position DESC)",
            "CREATE INDEX IF NOT EXISTS idx_server_member_roles_member ON server_member_roles(server_id, user_id)",
            // "Continuar de onde parou" do catálogo FilmesJr: um registro por sala da chamada e título. room_id é canal de
            // voz OU conversa direta (CanAccessCallAsync), por isso sem FK; é só metadado de reprodução, nunca mídia.
            """
            CREATE TABLE IF NOT EXISTS filmesjr_progress (
                room_id uuid NOT NULL,
                title_id varchar(160) NOT NULL,
                season_number integer NULL,
                episode_number integer NULL,
                position_seconds double precision NOT NULL DEFAULT 0,
                duration_seconds double precision NULL,
                updated_by uuid NULL REFERENCES users(id) ON DELETE SET NULL,
                updated_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (room_id, title_id)
            )
            """,
            // Relatório automático de transmissão ruim (ADR 0006): um relatório por transmissão (quem transmite + id do stream
            // dele) e as partes de quem assiste/transmite — só o log de estatísticas em texto, nunca mídia, IP ou candidato ICE.
            // room_id é canal de voz OU conversa direta (CanAccessCallAsync), por isso sem FK. emailed_at conta o limite diário.
            """
            CREATE TABLE IF NOT EXISTS stream_quality_reports (
                id uuid PRIMARY KEY,
                room_id uuid NOT NULL,
                broadcaster_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                stream_id varchar(128) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                emailed_at timestamptz NULL,
                attempts integer NOT NULL DEFAULT 0,
                skipped_reason varchar(120) NULL,
                UNIQUE (broadcaster_id, stream_id)
            )
            """,
            "CREATE INDEX IF NOT EXISTS idx_stream_quality_reports_pending ON stream_quality_reports(created_at) WHERE emailed_at IS NULL AND skipped_reason IS NULL",
            "CREATE INDEX IF NOT EXISTS idx_stream_quality_reports_emailed ON stream_quality_reports(emailed_at) WHERE emailed_at IS NOT NULL",
            """
            CREATE TABLE IF NOT EXISTS stream_quality_report_parts (
                id uuid PRIMARY KEY,
                report_id uuid NOT NULL REFERENCES stream_quality_reports(id) ON DELETE CASCADE,
                author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role varchar(10) NOT NULL CHECK (role IN ('viewer', 'sender')),
                client_report_id varchar(64) NOT NULL,
                summary varchar(1000) NOT NULL,
                log text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                UNIQUE (report_id, author_id, role)
            )
            """,
            // ADR 0006, extensão de 2026-11-12: "clicou em Assistir e a transmissão nunca abriu" usa as mesmas tabelas (e o
            // mesmo limite de 5 e-mails/dia); kind diz qual dos dois casos o relatório é. Linhas antigas = "quality".
            "ALTER TABLE stream_quality_reports ADD COLUMN IF NOT EXISTS kind varchar(20) NOT NULL DEFAULT 'quality'",
            // 2026-12-02: a cor padrão deixou de ser o verde-sálvia (#68806e) e passou a ser o azul cobalto do Dispeak.
            // Quem ainda estava no verde padrão (nunca escolheu cor) passa para o novo padrão; cor escolhida fica.
            "ALTER TABLE users ALTER COLUMN accent_color SET DEFAULT '#1a76cb'",
            "ALTER TABLE community_servers ALTER COLUMN accent_color SET DEFAULT '#1a76cb'",
            "UPDATE users SET accent_color='#1a76cb' WHERE accent_color='#68806e'",
            "UPDATE community_servers SET accent_color='#1a76cb' WHERE accent_color='#68806e'",
            // 2026-12-03: o azul cobalto foi desfeito a pedido do dono; o padrão volta a ser o verde-sálvia (#68806e).
            // Quem foi movido para o azul pela linha acima volta ao verde; cor escolhida fica.
            "ALTER TABLE users ALTER COLUMN accent_color SET DEFAULT '#68806e'",
            "ALTER TABLE community_servers ALTER COLUMN accent_color SET DEFAULT '#68806e'",
            "UPDATE users SET accent_color='#68806e' WHERE accent_color='#1a76cb'",
            "UPDATE community_servers SET accent_color='#68806e' WHERE accent_color='#1a76cb'"
        };
        foreach (var sql in statements)
        {
            await using var command = new NpgsqlCommand(sql, connection);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    public async Task<RegistrationResult> RegisterAsync(RegisterRequest request, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

        await using (var existsCommand = new NpgsqlCommand("SELECT id FROM users WHERE email = @email", connection, transaction))
        {
            existsCommand.Parameters.AddWithValue("email", request.Email);
            if (await existsCommand.ExecuteScalarAsync(cancellationToken) is not null)
                return new RegistrationResult(null!, null, false);
        }

        bool adminExists;
        await using (var adminCommand = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM users WHERE role = 'admin')", connection, transaction))
            adminExists = (bool)(await adminCommand.ExecuteScalarAsync(cancellationToken) ?? false);

        var userId = Guid.NewGuid();
        var role = adminExists ? "member" : "admin";
        var status = adminExists ? "pending" : "approved";
        var (hash, salt, iterations) = PasswordHasher.Hash(request.Password);
        var createdAt = DateTimeOffset.UtcNow;

        await using (var insert = new NpgsqlCommand("""
            INSERT INTO users
            (id, display_name, username, email, password_hash, password_salt, password_iterations, role, status, created_at, approved_at)
            VALUES (@id, @name, @username, @email, @hash, @salt, @iterations, @role, @status, @created, @approved)
            """, connection, transaction))
        {
            insert.Parameters.AddWithValue("id", userId);
            insert.Parameters.AddWithValue("name", request.DisplayName);
            insert.Parameters.AddWithValue("username", request.Username);
            insert.Parameters.AddWithValue("email", request.Email);
            insert.Parameters.AddWithValue("hash", hash);
            insert.Parameters.AddWithValue("salt", salt);
            insert.Parameters.AddWithValue("iterations", iterations);
            insert.Parameters.AddWithValue("role", role);
            insert.Parameters.AddWithValue("status", status);
            insert.Parameters.AddWithValue("created", createdAt);
            insert.Parameters.AddWithValue("approved", status == "approved" ? createdAt : DBNull.Value);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        string? approvalToken = null;
        if (status == "pending")
        {
            approvalToken = PasswordHasher.NewToken();
            await using var tokenCommand = new NpgsqlCommand("""
                INSERT INTO approval_tokens
                (token_hash, user_id, expires_at) VALUES (@hash, @user, @expires)
                """, connection, transaction);
            tokenCommand.Parameters.AddWithValue("hash", PasswordHasher.HashToken(approvalToken));
            tokenCommand.Parameters.AddWithValue("user", userId);
            tokenCommand.Parameters.AddWithValue("expires", DateTimeOffset.UtcNow.AddDays(7));
            await tokenCommand.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        var user = new AppUser(userId, request.DisplayName, request.Email, role, status, createdAt, Username: request.Username);
        return new RegistrationResult(user, approvalToken, true);
    }

    public async Task<StoredUser?> FindByEmailAsync(string email, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT id, display_name, email, role, status, created_at, avatar_url, banner_url, bio, accent_color, username, presence_status,
            password_hash, password_salt, password_iterations FROM users WHERE email = @email
            """, connection);
        command.Parameters.AddWithValue("email", email);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken)) return null;
        return ReadStoredUser(reader);
    }

    public async Task<(string Token, DateTimeOffset Expires)> CreateSessionAsync(Guid userId, CancellationToken cancellationToken)
    {
        var token = PasswordHasher.NewToken();
        var expires = DateTimeOffset.UtcNow.AddDays(30);
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (@hash, @user, @expires)", connection);
        command.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
        command.Parameters.AddWithValue("user", userId);
        command.Parameters.AddWithValue("expires", expires);
        await command.ExecuteNonQueryAsync(cancellationToken);
        return (token, expires);
    }

    public async Task<AppUser?> GetSessionUserAsync(string token, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("""
            SELECT u.id, u.display_name, u.email, u.role, u.status, u.created_at, u.avatar_url, u.banner_url, u.bio, u.accent_color, u.username, u.presence_status
            FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = @hash AND s.expires_at > now() AND u.status = 'approved'
            """, connection);
        command.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? ReadUser(reader) : null;
    }

    // Linha expirada só parava de autenticar (WHERE expires_at > now() na
    // leitura) — nunca era removida, acúmulo de lixo sem TTL/cron (achado em
    // auditoria, 2026-10-15). Chamado por SessionCleanupService a cada hora.
    public async Task<int> DeleteExpiredSessionsAsync(CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("DELETE FROM sessions WHERE expires_at < now()", connection);
        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // "Sair de todos os dispositivos" — apaga toda sessão do usuário, exceto
    // opcionalmente a sessão atual (quem pediu continua logado na própria aba).
    public async Task<int> DeleteAllSessionsForUserAsync(Guid userId, string? exceptToken, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand(
            exceptToken is null
                ? "DELETE FROM sessions WHERE user_id = @user"
                : "DELETE FROM sessions WHERE user_id = @user AND token_hash <> @exceptHash", connection);
        command.Parameters.AddWithValue("user", userId);
        if (exceptToken is not null) command.Parameters.AddWithValue("exceptHash", PasswordHasher.HashToken(exceptToken));
        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task DeleteSessionAsync(string token, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("DELETE FROM sessions WHERE token_hash = @hash", connection);
        command.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<string?> GetAdminEmailAsync(CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("SELECT email FROM users WHERE role = 'admin' AND status = 'approved' LIMIT 1", connection);
        return await command.ExecuteScalarAsync(cancellationToken) as string;
    }

    public async Task<IReadOnlyList<AppUser>> ListPendingAsync(CancellationToken cancellationToken)
    {
        var users = new List<AppUser>();
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("SELECT id, display_name, email, role, status, created_at, avatar_url, banner_url, bio, accent_color, username, presence_status FROM users WHERE status = 'pending' ORDER BY created_at", connection);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken)) users.Add(ReadUser(reader));
        return users;
    }

    public async Task<bool> ApproveUserAsync(Guid userId, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand("UPDATE users SET status = 'approved', approved_at = now() WHERE id = @id AND status = 'pending'", connection);
        command.Parameters.AddWithValue("id", userId);
        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    public async Task<AppUser?> ApproveByTokenAsync(string token, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        Guid? userId = null;
        await using (var tokenCommand = new NpgsqlCommand("""
            UPDATE approval_tokens SET used_at = now()
            WHERE token_hash = @hash AND used_at IS NULL AND expires_at > now() RETURNING user_id
            """, connection, transaction))
        {
            tokenCommand.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
            var result = await tokenCommand.ExecuteScalarAsync(cancellationToken);
            if (result is Guid id) userId = id;
        }
        if (userId is null) return null;
        await using (var approve = new NpgsqlCommand("UPDATE users SET status = 'approved', approved_at = now() WHERE id = @id", connection, transaction))
        {
            approve.Parameters.AddWithValue("id", userId.Value);
            await approve.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        await using var fetch = new NpgsqlCommand("SELECT id, display_name, email, role, status, created_at, avatar_url, banner_url, bio, accent_color, username, presence_status FROM users WHERE id = @id", connection);
        fetch.Parameters.AddWithValue("id", userId.Value);
        await using var reader = await fetch.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? ReadUser(reader) : null;
    }

    public async Task<PasswordResetDelivery?> CreatePasswordResetTokenAsync(string email, CancellationToken cancellationToken)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        Guid userId;
        string displayName;
        string storedEmail;
        await using (var find = new NpgsqlCommand("SELECT id,display_name,email FROM users WHERE email=@email AND status='approved' FOR UPDATE", connection, transaction))
        {
            find.Parameters.AddWithValue("email", email);
            await using var reader = await find.ExecuteReaderAsync(cancellationToken);
            if (!await reader.ReadAsync(cancellationToken)) return null;
            userId = reader.GetGuid(0);
            displayName = reader.GetString(1);
            storedEmail = reader.GetString(2);
        }

        await using (var recent = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM password_reset_tokens WHERE user_id=@user AND used_at IS NULL AND created_at > now() - interval '2 minutes')", connection, transaction))
        {
            recent.Parameters.AddWithValue("user", userId);
            if ((bool)(await recent.ExecuteScalarAsync(cancellationToken) ?? false)) return null;
        }

        var token = PasswordHasher.NewToken();
        await using (var insert = new NpgsqlCommand("INSERT INTO password_reset_tokens(token_hash,user_id,expires_at) VALUES(@hash,@user,@expires)", connection, transaction))
        {
            insert.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
            insert.Parameters.AddWithValue("user", userId);
            insert.Parameters.AddWithValue("expires", DateTimeOffset.UtcNow.AddMinutes(30));
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        return new PasswordResetDelivery(storedEmail, displayName, token);
    }

    public async Task<bool> ResetPasswordAsync(string token, string password, CancellationToken cancellationToken)
    {
        var (hash, salt, iterations) = PasswordHasher.Hash(password);
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        Guid? userId = null;
        await using (var consume = new NpgsqlCommand("UPDATE password_reset_tokens SET used_at=now() WHERE token_hash=@hash AND used_at IS NULL AND expires_at>now() RETURNING user_id", connection, transaction))
        {
            consume.Parameters.AddWithValue("hash", PasswordHasher.HashToken(token));
            var result = await consume.ExecuteScalarAsync(cancellationToken);
            if (result is Guid id) userId = id;
        }
        if (userId is null) return false;

        await using (var update = new NpgsqlCommand("UPDATE users SET password_hash=@passwordHash,password_salt=@salt,password_iterations=@iterations WHERE id=@user AND status='approved'", connection, transaction))
        {
            update.Parameters.AddWithValue("passwordHash", hash);
            update.Parameters.AddWithValue("salt", salt);
            update.Parameters.AddWithValue("iterations", iterations);
            update.Parameters.AddWithValue("user", userId.Value);
            if (await update.ExecuteNonQueryAsync(cancellationToken) != 1) return false;
        }
        await using (var sessions = new NpgsqlCommand("DELETE FROM sessions WHERE user_id=@user", connection, transaction))
        {
            sessions.Parameters.AddWithValue("user", userId.Value);
            await sessions.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var invalidate = new NpgsqlCommand("UPDATE password_reset_tokens SET used_at=COALESCE(used_at,now()) WHERE user_id=@user", connection, transaction))
        {
            invalidate.Parameters.AddWithValue("user", userId.Value);
            await invalidate.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
        return true;
    }

    // Troca a senha, encerra as outras sessões (a de `keepToken` continua) e invalida links de recuperação pendentes.
    public async Task ChangePasswordAsync(Guid userId, string password, string keepToken, CancellationToken cancellationToken)
    {
        var (hash, salt, iterations) = PasswordHasher.Hash(password);
        await using var connection = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using (var update = new NpgsqlCommand("UPDATE users SET password_hash=@passwordHash,password_salt=@salt,password_iterations=@iterations WHERE id=@user", connection, transaction))
        {
            update.Parameters.AddWithValue("passwordHash", hash);
            update.Parameters.AddWithValue("salt", salt);
            update.Parameters.AddWithValue("iterations", iterations);
            update.Parameters.AddWithValue("user", userId);
            await update.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var sessions = new NpgsqlCommand("DELETE FROM sessions WHERE user_id=@user AND token_hash<>@keep", connection, transaction))
        {
            sessions.Parameters.AddWithValue("user", userId);
            sessions.Parameters.AddWithValue("keep", PasswordHasher.HashToken(keepToken));
            await sessions.ExecuteNonQueryAsync(cancellationToken);
        }
        await using (var invalidate = new NpgsqlCommand("UPDATE password_reset_tokens SET used_at=COALESCE(used_at,now()) WHERE user_id=@user", connection, transaction))
        {
            invalidate.Parameters.AddWithValue("user", userId);
            await invalidate.ExecuteNonQueryAsync(cancellationToken);
        }
        await transaction.CommitAsync(cancellationToken);
    }

    private static AppUser ReadUser(NpgsqlDataReader reader) => new(
        reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetFieldValue<DateTimeOffset>(5),
        reader.IsDBNull(6) ? null : reader.GetString(6), reader.IsDBNull(7) ? null : reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8), reader.GetString(9), reader.GetString(10), reader.GetString(11));

    private static StoredUser ReadStoredUser(NpgsqlDataReader reader) => new(
        ReadUser(reader), (byte[])reader[12], (byte[])reader[13], reader.GetInt32(14));

    private static string ToConnectionString(string raw)
    {
        if (!raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) && !raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)) return raw;
        var uri = new Uri(raw);
        var credentials = uri.UserInfo.Split(':', 2);
        return new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Database = uri.AbsolutePath.Trim('/'),
            Username = Uri.UnescapeDataString(credentials[0]),
            Password = credentials.Length > 1 ? Uri.UnescapeDataString(credentials[1]) : "",
            SslMode = SslMode.Require,
            Pooling = true,
            MaxPoolSize = 20
        }.ConnectionString;
    }

    public ValueTask DisposeAsync() => _dataSource.DisposeAsync();
}

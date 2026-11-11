using Npgsql;

namespace Circulo.Api;

/// Progresso do catálogo FilmesJr por sala (tabela filmesjr_progress). Quem chama já validou o acesso à sala.
public sealed partial class AppDatabase
{
    public async Task<FilmesJrProgress?> GetFilmesJrProgressAsync(Guid roomId, string titleId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT title_id, season_number, episode_number, position_seconds, duration_seconds, updated_at FROM filmesjr_progress WHERE room_id=@room AND title_id=@title", connection);
        command.Parameters.AddWithValue("room", roomId);
        command.Parameters.AddWithValue("title", titleId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadFilmesJrProgress(reader) : null;
    }

    /// Upsert: o último a gravar vence (só quem conduz a sessão grava, a cada ~15 s e ao pausar/trocar/terminar).
    public async Task<FilmesJrProgress> SaveFilmesJrProgressAsync(Guid roomId, Guid userId, FilmesJrProgressValues values, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            INSERT INTO filmesjr_progress (room_id, title_id, season_number, episode_number, position_seconds, duration_seconds, updated_by, updated_at)
            VALUES (@room, @title, @season, @episode, @position, @duration, @user, now())
            ON CONFLICT (room_id, title_id) DO UPDATE SET season_number=EXCLUDED.season_number, episode_number=EXCLUDED.episode_number,
                position_seconds=EXCLUDED.position_seconds, duration_seconds=EXCLUDED.duration_seconds, updated_by=EXCLUDED.updated_by, updated_at=EXCLUDED.updated_at
            RETURNING title_id, season_number, episode_number, position_seconds, duration_seconds, updated_at
            """, connection);
        command.Parameters.AddWithValue("room", roomId);
        command.Parameters.AddWithValue("title", values.TitleId);
        command.Parameters.AddWithValue("season", (object?)values.SeasonNumber ?? DBNull.Value);
        command.Parameters.AddWithValue("episode", (object?)values.EpisodeNumber ?? DBNull.Value);
        command.Parameters.AddWithValue("position", values.PositionSeconds);
        command.Parameters.AddWithValue("duration", (object?)values.DurationSeconds ?? DBNull.Value);
        command.Parameters.AddWithValue("user", userId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return ReadFilmesJrProgress(reader);
    }

    private static FilmesJrProgress ReadFilmesJrProgress(NpgsqlDataReader reader) => new(
        reader.GetString(0),
        reader.IsDBNull(1) ? null : reader.GetInt32(1),
        reader.IsDBNull(2) ? null : reader.GetInt32(2),
        reader.GetDouble(3),
        reader.IsDBNull(4) ? null : reader.GetDouble(4),
        reader.GetFieldValue<DateTimeOffset>(5));
}

using Npgsql;

namespace Circulo.Api;

// Relatório automático de transmissão ruim (ADR 0006): as partes (só o log de estatísticas) e a fila do e-mail. As decisões
// (aceitar parte, quando mandar, limite diário) são de QualityReportRules; aqui só o SQL.
public sealed partial class AppDatabase
{
    /// Guarda a parte no relatório da transmissão (cria o relatório na primeira). false = descartada (já enviado, repetida, cheio).
    public async Task<bool> SaveQualityReportPartAsync(Guid roomId, Guid authorId, QualityReportRequest input, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var create = new NpgsqlCommand("""
            INSERT INTO stream_quality_reports (id, room_id, broadcaster_id, stream_id, kind) VALUES (@id, @room, @broadcaster, @stream, @kind)
            ON CONFLICT (broadcaster_id, stream_id) DO NOTHING
            """, connection, transaction))
        {
            create.Parameters.AddWithValue("id", Guid.NewGuid());
            create.Parameters.AddWithValue("room", roomId);
            create.Parameters.AddWithValue("broadcaster", input.BroadcasterUserId);
            create.Parameters.AddWithValue("stream", input.StreamId!);
            create.Parameters.AddWithValue("kind", QualityReportRules.KindOf(input));
            await create.ExecuteNonQueryAsync(ct);
        }
        Guid reportId; DateTimeOffset? emailedAt; string? skipped;
        await using (var select = new NpgsqlCommand("SELECT id, emailed_at, skipped_reason FROM stream_quality_reports WHERE broadcaster_id=@broadcaster AND stream_id=@stream FOR UPDATE", connection, transaction))
        {
            select.Parameters.AddWithValue("broadcaster", input.BroadcasterUserId);
            select.Parameters.AddWithValue("stream", input.StreamId!);
            await using var reader = await select.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct)) return false;
            reportId = reader.GetGuid(0);
            emailedAt = reader.IsDBNull(1) ? null : reader.GetFieldValue<DateTimeOffset>(1);
            skipped = reader.IsDBNull(2) ? null : reader.GetString(2);
        }
        var parts = new List<QualityReportPartKey>();
        await using (var list = new NpgsqlCommand("SELECT author_id, role FROM stream_quality_report_parts WHERE report_id=@report", connection, transaction))
        {
            list.Parameters.AddWithValue("report", reportId);
            await using var reader = await list.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) parts.Add(new QualityReportPartKey(reader.GetGuid(0), reader.GetString(1)));
        }
        if (!QualityReportRules.AcceptPart(new QualityReportState(emailedAt, skipped, parts), authorId, input.Role!)) { await transaction.CommitAsync(ct); return false; }
        await using (var insert = new NpgsqlCommand("""
            INSERT INTO stream_quality_report_parts (id, report_id, author_id, role, client_report_id, summary, log)
            VALUES (@id, @report, @author, @role, @client, @summary, @log)
            ON CONFLICT (report_id, author_id, role) DO NOTHING
            """, connection, transaction))
        {
            insert.Parameters.AddWithValue("id", Guid.NewGuid());
            insert.Parameters.AddWithValue("report", reportId);
            insert.Parameters.AddWithValue("author", authorId);
            insert.Parameters.AddWithValue("role", input.Role!);
            insert.Parameters.AddWithValue("client", input.ReportId!);
            insert.Parameters.AddWithValue("summary", input.Summary?.Trim() ?? "");
            insert.Parameters.AddWithValue("log", input.Log!);
            await insert.ExecuteNonQueryAsync(ct);
        }
        await transaction.CommitAsync(ct);
        return true;
    }

    /// Uma varredura: sob trava (uma instância por vez), aplica QualityReportRules.Plan aos pendentes, marca os que vão
    /// sair (emailed_at agora, conta no limite) e os descartados pelo limite, e devolve o conteúdo dos que vão sair.
    public async Task<(IReadOnlyList<QualityReportEmail> ToSend, int SkippedByLimit)> ClaimQualityReportsAsync(DateTimeOffset now, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using (var lockCommand = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtext('dispeak-quality-report'))", connection, transaction))
            await lockCommand.ExecuteNonQueryAsync(ct);
        int emailed, emailedConnection;
        await using (var count = new NpgsqlCommand("SELECT count(*) FILTER (WHERE kind <> @connection), count(*) FILTER (WHERE kind = @connection) FROM stream_quality_reports WHERE emailed_at > @since", connection, transaction))
        {
            count.Parameters.AddWithValue("since", now - QualityReportRules.DailyWindow);
            count.Parameters.AddWithValue("connection", QualityReportRules.KindConnection);
            await using var reader = await count.ExecuteReaderAsync(ct);
            await reader.ReadAsync(ct);
            emailed = Convert.ToInt32(reader.GetInt64(0));
            emailedConnection = Convert.ToInt32(reader.GetInt64(1));
        }
        var pending = new List<PendingQualityReport>();
        await using (var list = new NpgsqlCommand("""
            SELECT r.id, r.created_at, bool_or(p.role='viewer'), bool_or(p.role='sender'), r.kind
            FROM stream_quality_reports r JOIN stream_quality_report_parts p ON p.report_id=r.id
            WHERE r.emailed_at IS NULL AND r.skipped_reason IS NULL AND r.attempts < @max
            GROUP BY r.id, r.created_at, r.kind
            """, connection, transaction))
        {
            list.Parameters.AddWithValue("max", QualityReportRules.MaxSendAttempts);
            await using var reader = await list.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct)) pending.Add(new PendingQualityReport(reader.GetGuid(0), reader.GetFieldValue<DateTimeOffset>(1), reader.GetBoolean(2), reader.GetBoolean(3), reader.GetString(4)));
        }
        var plan = QualityReportRules.Plan(pending, emailed, now, emailedConnection);
        var send = plan.Where(item => item.Action == QualityReportAction.Send).Select(item => item.Id).ToArray();
        var skip = plan.Where(item => item.Action == QualityReportAction.SkipDailyLimit).Select(item => item.Id).ToArray();
        if (send.Length > 0)
        {
            await using var mark = new NpgsqlCommand("UPDATE stream_quality_reports SET emailed_at=@now, attempts=attempts+1 WHERE id = ANY(@ids)", connection, transaction);
            mark.Parameters.AddWithValue("now", now);
            mark.Parameters.AddWithValue("ids", send);
            await mark.ExecuteNonQueryAsync(ct);
        }
        if (skip.Length > 0)
        {
            await using var mark = new NpgsqlCommand("UPDATE stream_quality_reports SET skipped_reason='limite diário' WHERE id = ANY(@ids)", connection, transaction);
            mark.Parameters.AddWithValue("ids", skip);
            await mark.ExecuteNonQueryAsync(ct);
        }
        var emails = new List<QualityReportEmail>();
        foreach (var id in send)
        {
            Guid room = Guid.Empty, broadcaster = Guid.Empty; string broadcasterName = "", stream = "", kind = QualityReportRules.KindQuality; DateTimeOffset created = now;
            await using (var head = new NpgsqlCommand("SELECT r.room_id, r.broadcaster_id, u.display_name, r.stream_id, r.created_at, r.kind FROM stream_quality_reports r JOIN users u ON u.id=r.broadcaster_id WHERE r.id=@id", connection, transaction))
            {
                head.Parameters.AddWithValue("id", id);
                await using var reader = await head.ExecuteReaderAsync(ct);
                if (!await reader.ReadAsync(ct)) continue;
                room = reader.GetGuid(0); broadcaster = reader.GetGuid(1); broadcasterName = reader.GetString(2); stream = reader.GetString(3); created = reader.GetFieldValue<DateTimeOffset>(4); kind = reader.GetString(5);
            }
            var parts = new List<QualityReportPartView>();
            await using (var body = new NpgsqlCommand("""
                SELECT p.author_id, u.display_name, p.role, p.client_report_id, p.summary, p.log, p.created_at
                FROM stream_quality_report_parts p JOIN users u ON u.id=p.author_id WHERE p.report_id=@id ORDER BY p.created_at
                """, connection, transaction))
            {
                body.Parameters.AddWithValue("id", id);
                await using var reader = await body.ExecuteReaderAsync(ct);
                while (await reader.ReadAsync(ct)) parts.Add(new QualityReportPartView(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetFieldValue<DateTimeOffset>(6)));
            }
            emails.Add(new QualityReportEmail(id, room, broadcaster, broadcasterName, stream, created, parts, kind));
        }
        await transaction.CommitAsync(ct);
        return (emails, skip.Length);
    }

    /// O e-mail não saiu: devolve à fila (não conta no limite); depois de MaxSendAttempts, desiste.
    public async Task ReleaseQualityReportAsync(Guid id, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("UPDATE stream_quality_reports SET emailed_at=NULL, skipped_reason=CASE WHEN attempts >= @max THEN 'falha no envio' ELSE NULL END WHERE id=@id", connection);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("max", QualityReportRules.MaxSendAttempts);
        await command.ExecuteNonQueryAsync(ct);
    }
}

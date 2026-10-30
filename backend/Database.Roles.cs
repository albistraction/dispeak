using Npgsql;

namespace Circulo.Api;

/// Cargos de servidor (tags de membro): tabela server_roles + atribuições em server_member_roles.
/// A autorização (dono ou administrador) é decidida em Program.cs por ServerRoleRules.CanManage.
public sealed partial class AppDatabase
{
    const string RoleColumns = "r.id,r.server_id,r.name,r.color,r.position,r.hoist,r.created_at,(SELECT count(*) FROM server_member_roles mr WHERE mr.role_id=r.id)::int";

    public async Task<Guid?> GetServerOwnerIdAsync(Guid serverId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT owner_id FROM community_servers WHERE id=@server", connection);
        command.Parameters.AddWithValue("server", serverId);
        return await command.ExecuteScalarAsync(ct) as Guid?;
    }

    public async Task<bool> IsServerMemberAsync(Guid serverId, Guid userId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("SELECT EXISTS(SELECT 1 FROM server_members WHERE server_id=@server AND user_id=@user)", connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("user", userId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    public async Task<IReadOnlyList<ServerRole>> ListServerRolesAsync(Guid serverId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        return await ListServerRolesAsync(connection, null, serverId, ct);
    }

    static async Task<IReadOnlyList<ServerRole>> ListServerRolesAsync(NpgsqlConnection connection, NpgsqlTransaction? transaction, Guid serverId, CancellationToken ct)
    {
        var roles = new List<ServerRole>();
        await using var command = new NpgsqlCommand($"SELECT {RoleColumns} FROM server_roles r WHERE r.server_id=@server ORDER BY r.position DESC, r.created_at", connection, transaction);
        command.Parameters.AddWithValue("server", serverId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct)) roles.Add(ReadRole(reader));
        return roles;
    }

    /// Cargo novo entra embaixo de todos (como no Discord); a ordem é renumerada pelo PUT de ordem.
    public async Task<ServerRole> CreateServerRoleAsync(Guid serverId, ServerRoleValues values, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand($"""
            WITH inserted AS (
              INSERT INTO server_roles (id,server_id,name,color,position,hoist)
              SELECT @id,@server,@name,@color,COALESCE((SELECT MIN(position) FROM server_roles WHERE server_id=@server),1)-1,@hoist
              RETURNING *
            )
            SELECT {RoleColumns} FROM inserted r
            """, connection);
        command.Parameters.AddWithValue("id", Guid.NewGuid()); command.Parameters.AddWithValue("server", serverId);
        command.Parameters.AddWithValue("name", values.Name); command.Parameters.AddWithValue("color", (object?)values.Color ?? DBNull.Value); command.Parameters.AddWithValue("hoist", values.Hoist);
        await using var reader = await command.ExecuteReaderAsync(ct);
        await reader.ReadAsync(ct);
        return ReadRole(reader);
    }

    public async Task<ServerRole?> UpdateServerRoleAsync(Guid serverId, Guid roleId, ServerRoleValues values, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand($"""
            WITH updated AS (UPDATE server_roles SET name=@name,color=@color,hoist=@hoist WHERE id=@role AND server_id=@server RETURNING *)
            SELECT {RoleColumns} FROM updated r
            """, connection);
        command.Parameters.AddWithValue("role", roleId); command.Parameters.AddWithValue("server", serverId);
        command.Parameters.AddWithValue("name", values.Name); command.Parameters.AddWithValue("color", (object?)values.Color ?? DBNull.Value); command.Parameters.AddWithValue("hoist", values.Hoist);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadRole(reader) : null;
    }

    /// Devolve null quando a lista não bate com os cargos do servidor (alguém criou/apagou um cargo no meio).
    public async Task<IReadOnlyList<ServerRole>?> ReorderServerRolesAsync(Guid serverId, IReadOnlyList<Guid> orderedRoleIds, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        var existing = (await ListServerRolesAsync(connection, transaction, serverId, ct)).Select(role => role.Id).ToHashSet();
        if (!ServerRoleRules.ValidOrder(orderedRoleIds, existing)) return null;
        foreach (var (roleId, position) in ServerRoleRules.PositionsFor(orderedRoleIds))
        {
            await using var command = new NpgsqlCommand("UPDATE server_roles SET position=@position WHERE id=@role AND server_id=@server", connection, transaction);
            command.Parameters.AddWithValue("position", position); command.Parameters.AddWithValue("role", roleId); command.Parameters.AddWithValue("server", serverId);
            await command.ExecuteNonQueryAsync(ct);
        }
        var roles = await ListServerRolesAsync(connection, transaction, serverId, ct);
        await transaction.CommitAsync(ct);
        return roles;
    }

    public async Task<bool> DeleteServerRoleAsync(Guid serverId, Guid roleId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("DELETE FROM server_roles WHERE id=@role AND server_id=@server", connection);
        command.Parameters.AddWithValue("role", roleId); command.Parameters.AddWithValue("server", serverId);
        return await command.ExecuteNonQueryAsync(ct) > 0;
    }

    /// Atribui (idempotente). false quando o cargo não é deste servidor ou a pessoa não é membro.
    public async Task<bool> AssignServerRoleAsync(Guid serverId, Guid userId, Guid roleId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH target AS (
              SELECT r.server_id, m.user_id, r.id AS role_id FROM server_roles r
              JOIN server_members m ON m.server_id=r.server_id AND m.user_id=@user
              WHERE r.id=@role AND r.server_id=@server
            ), inserted AS (
              INSERT INTO server_member_roles (server_id,user_id,role_id) SELECT server_id,user_id,role_id FROM target ON CONFLICT DO NOTHING
            )
            SELECT EXISTS(SELECT 1 FROM target)
            """, connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("role", roleId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    /// Remove (idempotente). false só quando o cargo não é deste servidor.
    public async Task<bool> UnassignServerRoleAsync(Guid serverId, Guid userId, Guid roleId, CancellationToken ct)
    {
        await using var connection = await _dataSource.OpenConnectionAsync(ct);
        await using var command = new NpgsqlCommand("""
            WITH deleted AS (DELETE FROM server_member_roles WHERE server_id=@server AND user_id=@user AND role_id=@role)
            SELECT EXISTS(SELECT 1 FROM server_roles WHERE id=@role AND server_id=@server)
            """, connection);
        command.Parameters.AddWithValue("server", serverId); command.Parameters.AddWithValue("user", userId); command.Parameters.AddWithValue("role", roleId);
        return (bool?)await command.ExecuteScalarAsync(ct) ?? false;
    }

    static async Task<Dictionary<Guid, List<Guid>>> ListMemberRoleIdsAsync(NpgsqlConnection connection, Guid serverId, CancellationToken ct)
    {
        var assignments = new Dictionary<Guid, List<Guid>>();
        await using var command = new NpgsqlCommand("SELECT mr.user_id, mr.role_id FROM server_member_roles mr JOIN server_roles r ON r.id=mr.role_id WHERE mr.server_id=@server ORDER BY r.position DESC", connection);
        command.Parameters.AddWithValue("server", serverId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            if (!assignments.TryGetValue(reader.GetGuid(0), out var list)) assignments[reader.GetGuid(0)] = list = [];
            list.Add(reader.GetGuid(1));
        }
        return assignments;
    }

    static ServerRole ReadRole(NpgsqlDataReader reader) => new(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetInt32(4), reader.GetBoolean(5), reader.GetFieldValue<DateTimeOffset>(6), reader.GetInt32(7));
}

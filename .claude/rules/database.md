---
paths:
  - "backend/Data/*.cs"
  - "backend/Contracts/Models.cs"
---

# Banco (PostgreSQL 17, `AppDatabase`)

Schema tabela por tabela: `docs/agent-index/database.md`. Mudança de schema
segue a skill `database-migration`.

- **DB-01** tabela/índice/coluna nova = statement `IF NOT EXISTS` **acrescentado ao fim** de `AppDatabase.InitializeAsync`. Nunca editar nem remover statement publicado: ele roda a cada boot em todos os ambientes.
- **DB-02** sem ORM nem ferramenta de migration.
- **BE-04** consultas com parâmetros nomeados.
- Domínio novo e grande → `backend/Data/Database.<Área>.cs` como `partial class AppDatabase` (modelo: `Database.Communities.cs`).
- Várias escritas que precisam ser atômicas: `await using var transaction = await connection.BeginTransactionAsync(ct);` (padrão de `Database.Communities.cs:68`). Use `IsolationLevel.Serializable` quando houver corrida de "criar se não existe" (`Database.Direct.cs:44`).

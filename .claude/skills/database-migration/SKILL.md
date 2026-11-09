---
name: database-migration
description: Altera o schema PostgreSQL do Dispeak (tabela, coluna, índice, constraint, backfill) no padrão append-only de AppDatabase.InitializeAsync. Use sempre que uma mudança precisar de dado novo persistido ou de índice. Não existe ferramenta de migration no projeto — não crie uma.
---

# Migração de banco

**Objetivo**: mudar o schema de forma idempotente, compatível com o código em
produção e segura para rodar a cada boot.

**Contexto mínimo**: `docs/agent-index/database.md` (tabela afetada) e a lista
de statements de `InitializeAsync` em `backend/Data/Database.cs`. Regras DB-01,
DB-02, BE-04.

## Procedimento

1. **Analisar**: leia a tabela atual em `database.md` e o `CREATE TABLE`
   original. Confirme quem lê/escreve a tabela (Grep do nome em `backend/`).
2. **Compatibilidade**: o statement novo roda num banco que já tem dados e com
   a versão anterior do backend possivelmente ainda no ar durante o deploy.
   Portanto: coluna nova é `NULL` ou tem `DEFAULT`; nada de `DROP`/`RENAME` de
   coluna em uso; constraint nova só depois de os dados obedecerem a ela.
3. **Escrever** o statement com `IF NOT EXISTS` (`CREATE TABLE`,
   `CREATE INDEX`, `ALTER TABLE … ADD COLUMN IF NOT EXISTS`) e **acrescentar ao
   fim** da lista de `InitializeAsync`. Nunca edite um statement já publicado.
   Backfill: `UPDATE … WHERE coluna IS NULL` (idempotente).
4. **Integridade**: `REFERENCES … ON DELETE` coerente com as tabelas vizinhas;
   índice para toda coluna usada em filtro frequente ou FK consultada.
5. **Código**: consultas parametrizadas no `Database.<Área>.cs` do domínio;
   DTO em `Models.cs`; escritas múltiplas atômicas com `BeginTransactionAsync`.
6. **Testar**: suba o backend duas vezes seguidas contra o mesmo banco
   (`docker compose up --build`) — o segundo boot não pode falhar. Regra de
   domínio nova → xunit em `tests/backend/`.
7. **Documentar** em `docs/agent-index/database.md` (`[TABLE:nome]`) e no
   `index.json` (módulo), na mesma mudança.

## Reversão

Não há down-migration. Documente no PR como reverter: geralmente "o statement
é inerte para o código antigo; reverter o código basta". Se não for inerte, a
mudança precisa ser dividida em duas entregas.

## Validações

`npm run test:backend`; dois boots limpos; `npm run check:governance`.

## Resultado esperado

Statement(s) novo(s) no fim da lista, código e docs atualizados, estratégia de
reversão escrita.

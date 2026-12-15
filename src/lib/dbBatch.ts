export type SqlStatement = {
    sql: string;
    args?: unknown[];
};

/**
 * Runs a group of related statements in one libSQL batch when available.
 * Transaction.batch rejects on a statement error but leaves rollback to its caller.
 */
export async function executeBatch(executor: any, statements: SqlStatement[]) {
    if (statements.length === 0) return [];

    if (typeof executor?.batch === 'function') {
        return executor.batch(statements);
    }

    const results = [];
    for (const statement of statements) {
        results.push(await executor.execute(statement));
    }
    return results;
}

/**
 * Runs fixed SQL statements as one script on HTTP clients that support it.
 * Test doubles and other clients fall back to ordered individual executions.
 */
export async function executeSqlScript(executor: any, statements: string[]) {
    if (statements.length === 0) return;

    if (typeof executor?.executeMultiple === 'function') {
        return executor.executeMultiple(`${statements.join(';\n')};`);
    }

    for (const sql of statements) {
        await executor.execute(sql);
    }
}

/**
 * Preserves the existing best-effort column migration behavior while collapsing
 * the normal path into one HTTP script request. A failed script may have applied
 * a prefix, so retry each fixed statement independently and let the caller log
 * individual failures. Subrequest-limit failures are rethrown immediately.
 */
export async function executeSqlStatementsBestEffort(
    executor: any,
    statements: string[],
    onError: (error: unknown, sql: string) => void,
) {
    if (statements.length === 0) return;

    if (typeof executor?.executeMultiple === 'function') {
        try {
            await executeSqlScript(executor, statements);
            return;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (message.toLowerCase().includes('subrequest')) throw error;
        }
    }

    for (const sql of statements) {
        try {
            await executor.execute(sql);
        } catch (error) {
            onError(error, sql);
        }
    }
}

import mysql, {
  type Pool,
  type PoolConnection,
  type RowDataPacket,
  type ResultSetHeader,
} from "mysql2/promise";

export type QueryResult = { rows: Record<string, any>[]; rowCount: number };
type Executor = Pool | PoolConnection;
export type Client = { query: Database["query"]; release(): void };

export function decodeJsonColumns(row: Record<string, any>): Record<string, any> {
  return Object.fromEntries(['body', 'manifest', 'validation'].filter(key => typeof row[key] === 'string').map(key => [key, JSON.parse(row[key])]));
}

async function query(
  executor: Executor,
  sql: string,
  values: unknown[] = [],
): Promise<QueryResult> {
  const parameters = values.map((value) =>
    value !== null &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value)
      ? JSON.stringify(value)
      : value,
  );
  const [result] = await executor.query<RowDataPacket[] | ResultSetHeader>(
    sql,
    parameters,
  );
  if (Array.isArray(result)) {
    const rows = result.map((row) => ({
      ...row,
      // MariaDB exposes JSON as LONGTEXT; MySQL's driver usually decodes it.
      ...decodeJsonColumns(row),
      ...(Object.hasOwn(row, "disabled")
        ? { disabled: Boolean(row.disabled) }
        : {}),
    }));
    return { rows, rowCount: rows.length };
  }
  return { rows: [], rowCount: result.affectedRows };
}

export class Database {
  constructor(private readonly pool: Pool) {}
  query(sql: string, values?: unknown[]) {
    return query(this.pool, sql, values);
  }
  async connect(): Promise<Client> {
    const connection = await this.pool.getConnection();
    return {
      query: (sql, values) => query(connection, sql, values),
      release: () => connection.release(),
    };
  }
  end() {
    return this.pool.end();
  }
}

export function database(uri = process.env.DATABASE_URL): Database {
  if (!uri)
    throw new Error(
      "DATABASE_URL is required; copy server/.env.example to server/.env",
    );
  const url = new URL(uri);
  if (url.protocol !== "mysql:")
    throw new Error("DATABASE_URL must use mysql://");
  return new Database(
    mysql.createPool({
      host: url.hostname,
      port: Number(url.port || 3306),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: decodeURIComponent(url.pathname.slice(1)),
      connectionLimit: 10,
      timezone: "Z",
      charset: "utf8mb4",
      multipleStatements: false,
    }),
  );
}

export async function transaction<T>(
  db: Database,
  fn: (client: Client) => Promise<T>,
) {
  const client = await db.connect();
  try {
    await client.query("START TRANSACTION");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

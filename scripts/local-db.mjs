import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("..", import.meta.url));
export function localDatabase(path = ":memory:") {
  if (path !== ":memory:") { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); chmodSync(dirname(path), 0o700); }
  const sqlite = new DatabaseSync(path);
  if (path !== ":memory:") chmodSync(path, 0o600);
  // Only the local emulator applies generated schema at startup.
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)",
  );
  for (const file of readdirSync(join(root, "drizzle"))
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    if (
      !sqlite
        .prepare("SELECT name FROM local_migrations WHERE name=?")
        .get(file)
    ) {
      sqlite.exec(readFileSync(join(root, "drizzle", file), "utf8"));
      sqlite.prepare("INSERT INTO local_migrations VALUES (?)").run(file);
    }
  }
  sqlite.exec(`CREATE TABLE IF NOT EXISTS local_jobs (
    id TEXT PRIMARY KEY, task_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL,
    data TEXT NOT NULL, updated_at TEXT NOT NULL
  )`);
  sqlite.exec("CREATE TABLE IF NOT EXISTS local_usage (name TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)");
  const prepare = (sql) => ({
    bind: (...args) => ({
      first: async () => sqlite.prepare(sql).get(...args) || null,
      run: async () => ({
        meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) },
      }),
    }),
  });
  return { prepare, sqlite, close: () => sqlite.close() };
}

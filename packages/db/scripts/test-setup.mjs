import { readFile } from "node:fs/promises";
import path from "node:path";
import { packageRoot } from "./db.mjs";

const readSql = (name) => readFile(path.join(packageRoot, "sql", name), "utf8");

export async function installTestTools(client) {
  await client.query("create extension if not exists pgtap with schema extensions");
  await client.query(await readSql("test-factories.sql"));
}

export async function clearLocalData(client) {
  await client.query(await readSql("clear-local-data.sql"));
}

export async function refuseToCommit(client) {
  await client.query(await readSql("never-commit.sql"));
}

export const COMMIT_REFUSED = "NOCMT";

export async function isStillGuarded(client) {
  const { rows } = await client.query(
    "select to_regclass('pg_temp.never_commit') is not null as guarded",
  );
  return rows[0].guarded;
}

async function appContents(client) {
  const { rows: tables } = await client.query(
    "select format('%I.%I', schemaname, tablename) as name from pg_catalog.pg_tables where schemaname = 'app' order by 1",
  );
  const contents = new Map();
  for (const { name } of tables) {
    const { rows } = await client.query(
      `select (to_jsonb(t) - 'updated_at' - 'updated_by')::text as row from ${name} t order by 1`,
    );
    contents.set(name, JSON.stringify(rows));
  }
  return contents;
}

export async function clearingProblem(client) {
  await client.query("begin");
  try {
    const before = await appContents(client);
    await clearLocalData(client);
    const after = await appContents(client);
    const changed = [...before.keys()].filter(
      (name) => before.get(name) !== after.get(name),
    );
    return changed.length > 0
      ? `it leaves ${changed.join(", ")} different from what the migrations put there`
      : null;
  } catch (error) {
    return `it fails on this schema: ${error.message}`;
  } finally {
    await client.query("rollback");
  }
}

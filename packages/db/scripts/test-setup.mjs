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

export async function tablesClearingChanges(client) {
  await client.query("begin");
  try {
    const before = await appContents(client);
    await clearLocalData(client);
    const after = await appContents(client);
    return [...before.keys()].filter((name) => before.get(name) !== after.get(name));
  } finally {
    await client.query("rollback");
  }
}

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { databaseUrl, repoRoot, withClient } from "./db.mjs";
import {
  COMMIT_REFUSED,
  clearLocalData,
  installTestTools,
  isStillGuarded,
  refuseToCommit,
} from "./test-setup.mjs";

const NEEDS_FULL_RUN = new Set(["25001", "25006", "55P04"]);

class Refusal extends Error {}

function needsFullRun(file) {
  return new Refusal(
    `${path.basename(file)} can't run inside a transaction, so it can't be rolled back. Use \`pnpm test:db\` for it.`,
  );
}

function triedToCommit(file) {
  return new Refusal(
    `${path.basename(file)} can't run inside a transaction: it commits, or runs \`set constraints all immediate\`. Name the constraints instead of \`all\`, or use \`pnpm test:db\` for it.`,
  );
}

function requireLocalDatabase() {
  const { hostname } = new URL(databaseUrl());
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname)) {
    throw new Refusal(`This only runs against a local database, not ${hostname}.`);
  }
}

function isUnchanged(source, statements) {
  let rest = source;
  for (const statement of statements) {
    const at = rest.indexOf(statement);
    if (at === -1 || /[^\s;]/.test(rest.slice(0, at))) return false;
    rest = rest.slice(at + statement.length);
  }
  return !/[^\s;]/.test(rest);
}

async function migrationsOnDisk(dir) {
  const files = (await readdir(dir)).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
  return Promise.all(
    files.map(async (file) => ({
      file,
      version: file.split("_")[0],
      source: await readFile(path.join(dir, file), "utf8"),
    })),
  );
}

async function appliedMigrations(client) {
  const { rows } = await client.query(
    "select version, statements from supabase_migrations.schema_migrations order by version",
  );
  return new Map(rows.map((row) => [row.version, row.statements ?? []]));
}

function pendingMigrations(onDisk, applied) {
  const known = new Set(onDisk.map(({ version }) => version));
  const orphan = [...applied.keys()].find((version) => !known.has(version));
  if (orphan) {
    throw new Refusal(
      `Migration ${orphan} is applied locally but isn't on disk. \`pnpm db:reset\` rebuilds the database from the files.`,
    );
  }

  const edited = onDisk.findIndex(
    ({ version, source }) =>
      applied.has(version) && !isUnchanged(source, applied.get(version)),
  );
  if (edited !== -1) {
    const previous = onDisk[edited - 1];
    const reset = previous
      ? `pnpm db:reset --version ${previous.version}`
      : "pnpm db:reset";
    throw new Refusal(
      `${onDisk[edited].file} has changed since it was applied locally. Run \`${reset}\` once, which wipes local data and leaves the migration pending; after that each edit is picked up without a reset.`,
    );
  }

  return onDisk.filter(({ version }) => !applied.has(version));
}

async function applyMigration(client, { file, source }) {
  try {
    await client.query(source);
  } catch (error) {
    if (error.code === COMMIT_REFUSED) throw triedToCommit(file);
    if (NEEDS_FULL_RUN.has(error.code)) throw needsFullRun(file);
    throw new Refusal(`${file} failed: ${error.message}`);
  }
  if (!(await isStillGuarded(client))) throw needsFullRun(file);
}

function tapFrom(client, sql) {
  const lines = [];
  return new Promise((resolve) => {
    const query = client.query(new pg.Query(sql));
    query.on("row", (row) => {
      for (const value of Object.values(row)) {
        if (typeof value === "string" && /^(ok |not ok |1\.\.|#)/.test(value)) {
          lines.push(value);
        }
      }
    });
    query.on("end", () => resolve({ lines, error: null }));
    query.on("error", (error) => resolve({ lines, error }));
  });
}

function report({ lines, error }) {
  const results = lines.filter((line) => /^(ok|not ok) /.test(line));
  const failures = results.filter(
    (line) => /^not ok /.test(line) && !/^.*# TODO/.test(line),
  );
  const plan = lines.find((line) => line.startsWith("1.."));
  const planned = plan ? Number(plan.match(/^1\.\.(\d+)/)[1]) : null;

  for (const failure of failures) console.error(failure);
  if (error) console.error(`✖ Stopped by an error: ${error.message}`);
  else if (planned === null) console.error("✖ The file has no plan.");
  else if (planned !== results.length) {
    console.error(`✖ It planned ${planned} tests but ran ${results.length}.`);
  }
  const passed = !error && failures.length === 0 && planned === results.length;
  const count = (n) => `${n} ${n === 1 ? "test" : "tests"}`;
  if (passed) console.log(`✔ ${count(results.length)} passed`);
  else console.error(`✖ ${count(failures.length)} failed of ${results.length} run`);
  return passed;
}

async function runFile(testFile) {
  requireLocalDatabase();
  const test = await readFile(testFile, "utf8");
  const onDisk = await migrationsOnDisk(
    path.resolve(path.dirname(testFile), "..", "migrations"),
  );

  return withClient(async (client) => {
    const pending = pendingMigrations(onDisk, await appliedMigrations(client));
    await client.query("set default_transaction_read_only = on");
    await client.query("begin read write");
    try {
      await refuseToCommit(client);
      await clearLocalData(client).catch((error) => {
        throw new Refusal(
          `sql/clear-local-data.sql doesn't fit the local schema: ${error.message}`,
        );
      });
      for (const migration of pending) await applyMigration(client, migration);
      await installTestTools(client);
      const tap = await tapFrom(client, test);
      if (tap.error?.code === COMMIT_REFUSED) throw triedToCommit(testFile);
      return report(tap);
    } finally {
      await client.query("rollback");
    }
  });
}

const [file, ...extra] = process.argv.slice(2);
if (!file || extra.length > 0) {
  console.error("Usage: pnpm test:db:file supabase/tests/<name>_test.sql");
  process.exit(1);
}

try {
  process.exitCode = (await runFile(path.resolve(repoRoot, file))) ? 0 : 1;
} catch (error) {
  if (error.code === "ECONNREFUSED") {
    console.error("✖ Local Supabase isn't running. `pnpm db:start` starts it.");
  } else if (error instanceof Refusal) {
    console.error(`✖ ${error.message}`);
  } else {
    throw error;
  }
  process.exitCode = 1;
}

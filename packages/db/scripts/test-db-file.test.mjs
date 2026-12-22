import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { withClient } from "./db.mjs";

const script = fileURLToPath(new URL("test-db-file.mjs", import.meta.url));
const project = mkdtempSync(path.join(tmpdir(), "test-db-file-"));
const migrations = path.join(project, "migrations");
const appliedFiles = [];

before(async () => {
  mkdirSync(migrations);
  mkdirSync(path.join(project, "tests"));
  const { rows } = await withClient((client) =>
    client.query(
      "select version, name, statements from supabase_migrations.schema_migrations order by version",
    ),
  );
  for (const { version, name, statements } of rows) {
    const file = `${version}_${name}.sql`;
    appliedFiles.push(file);
    writeFileSync(path.join(migrations, file), `${statements.join(";\n\n")};\n`);
  }
});

after(() => rmSync(project, { recursive: true }));

const PASSES = "select plan(1);\nselect ok(true, 'fine');";

function run(body, { pending, env, ending = "rollback;" } = {}) {
  const file = path.join(project, "tests", "fixture_test.sql");
  const added = path.join(migrations, "29990101000100_fixture.sql");
  writeFileSync(file, `begin;\n${body}\nselect * from finish();\n${ending}\n`);
  if (pending) writeFileSync(added, pending);
  const result = spawnSync(process.execPath, [script, file], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  if (pending) rmSync(added);
  return { status: result.status, output: result.stdout + result.stderr };
}

const footprint = () =>
  withClient(async (client) => {
    const { rows } = await client.query(`
      select
        (select count(*) from auth.users) as users,
        (select count(*) from app.products) as products,
        (select shop_phone from app.shop_settings) as phone,
        to_regclass('app.fixture') as fixture,
        (select count(*) from supabase_migrations.schema_migrations) as migrations
    `);
    return rows[0];
  });

describe("one pgTAP file", () => {
  test("passes when every test in it passes", () => {
    const { status, output } = run(PASSES);
    assert.equal(status, 0, output);
    assert.match(output, /1 test passed/);
  });

  test("fails, naming the test, when one fails", () => {
    const { status, output } = run(
      "select plan(2);\nselect ok(true, 'fine');\nselect ok(false, 'the broken one');",
    );
    assert.equal(status, 1);
    assert.match(output, /not ok 2 - the broken one/);
  });

  test("fails when it runs fewer tests than it planned", () => {
    const { status, output } = run("select plan(2);\nselect ok(true, 'fine');");
    assert.equal(status, 1);
    assert.match(output, /planned 2 tests but ran 1/);
  });

  test("fails, with the results so far, when a statement breaks it", () => {
    const { status, output } = run(
      "select plan(2);\nselect ok(false, 'before the break');\nselect nonsense();",
    );
    assert.equal(status, 1);
    assert.match(output, /not ok 1 - before the break/);
    assert.match(output, /function nonsense\(\) does not exist/);
  });

  test("starts with the factories and without seed or local data", () => {
    const { status, output } = run(`
      select plan(3);
      select is((select count(*) from auth.users), 0::bigint, 'no accounts');
      select is((select shop_phone from app.shop_settings), null, 'no Shop phone');
      select isnt(tests.create_user('customer'), null, 'a factory works');
    `);
    assert.equal(status, 0, output);
  });

  test("leaves the database as it found it", async () => {
    const found = await footprint();
    const { status, output } = run(
      `select plan(1);
       insert into app.fixture values (1);
       select isnt(tests.create_user('customer'), null, 'made an account');`,
      { pending: "create table app.fixture (id integer);\n" },
    );
    assert.equal(status, 0, output);
    assert.deepEqual(await footprint(), found);
  });

  for (const ending of [
    "commit;",
    "select 1; commit;",
    "commit; -- keep",
    "commit and chain;",
    "end; -- keep",
  ]) {
    test(`is refused when it ends with \`${ending}\``, async () => {
      const found = await footprint();
      const { status, output } = run(PASSES, { ending });
      assert.equal(status, 1);
      assert.match(output, /fixture_test\.sql can't run inside a transaction/);
      assert.deepEqual(await footprint(), found);
    });
  }

  test("can't write after its own rollback", async () => {
    const found = await footprint();
    const { status, output } = run(PASSES, {
      ending: "rollback;\ncreate table app.fixture (id integer);",
    });
    assert.equal(status, 1);
    assert.match(output, /read-only transaction/);
    assert.deepEqual(await footprint(), found);
  });

  test("is told to name the constraints it makes immediate", () => {
    const { status, output } = run(`set constraints all immediate;\n${PASSES}`);
    assert.equal(status, 1);
    assert.match(output, /set constraints all immediate.*name the constraints/i);
  });

  test("may use a plpgsql block whose end stands alone", () => {
    const { status, output } = run(`do $$\nbegin\n  perform 1;\nend;\n$$;\n${PASSES}`);
    assert.equal(status, 0, output);
  });

  test("fails when only the diagnostics of a failure mention a TODO", () => {
    const { status, output } = run(
      "select plan(1);\nselect is('# TODO call'::text, 'kept'::text, 'a note');",
    );
    assert.equal(status, 1);
    assert.match(output, /not ok 1 - a note/);
  });

  test("starts from the agreed shop rules and no uploads, whatever was changed locally", () => {
    const { status, output } = run(
      `select plan(3);
       select is(delivery_radius_meters, 5000, 'the radius') from app.shop_settings;
       select is(count(*), 7::bigint, 'every weekday') from app.ordering_hours;
       select is(count(*), 0::bigint, 'no uploads') from storage.objects;`,
    );
    assert.equal(status, 0, output);
  });

  test("is refused against a database that isn't local", () => {
    const { status, output } = run(PASSES, {
      env: {
        SUPABASE_DB_URL: "postgresql://postgres:x@db.example.invalid:5432/postgres",
      },
    });
    assert.equal(status, 1);
    assert.match(output, /only runs against a local database/);
  });

  test("says how to start the database when it isn't running", () => {
    const { status, output } = run(PASSES, {
      env: { SUPABASE_DB_URL: "postgresql://postgres:postgres@127.0.0.1:1/postgres" },
    });
    assert.equal(status, 1);
    assert.match(output, /isn't running.*pnpm db:start/);
  });
});

describe("a migration", () => {
  test("that breaks is named", () => {
    const { status, output } = run(PASSES, { pending: "create table nonsense.x ();\n" });
    assert.equal(status, 1);
    assert.match(output, /29990101000100_fixture\.sql/);
  });

  for (const [name, sql] of [
    ["creates an index concurrently", "create index concurrently i on app.orders (id);"],
    [
      "uses an enum value it adds",
      "alter type app.prep_status add value 'x';\nselect 'x'::app.prep_status;",
    ],
    ["commits", "create table app.fixture (id integer);\ncommit;"],
    ["commits its own block", "begin;\ncreate table app.fixture (id integer);\nend;"],
    ["rolls back", "create table app.fixture (id integer);\nrollback;"],
  ]) {
    test(`that ${name} is sent to test:db`, async () => {
      const found = await footprint();
      const { status, output } = run(PASSES, { pending: `${sql}\n` });
      assert.equal(status, 1);
      assert.match(output, /fixture\.sql.*can't run inside a transaction/);
      assert.match(output, /pnpm test:db/);
      assert.deepEqual(await footprint(), found);
    });
  }

  test("edited since it was applied stops the run, with the way out", () => {
    const [previous, last] = appliedFiles.slice(-2);
    writeFileSync(path.join(migrations, last), "select 'edited';\n");
    const { status, output } = run(PASSES);
    assert.equal(status, 1);
    assert.match(output, new RegExp(last));
    assert.match(
      output,
      new RegExp(`pnpm db:reset --version ${previous.split("_")[0]}\\b`),
    );
  });

  test("applied here but missing on disk stops the run", () => {
    const [version] = appliedFiles.at(-1).split("_");
    rmSync(path.join(migrations, appliedFiles.at(-1)));
    const { status, output } = run(PASSES);
    assert.equal(status, 1);
    assert.match(output, new RegExp(`${version}[\\s\\S]*pnpm db:reset`));
  });
});

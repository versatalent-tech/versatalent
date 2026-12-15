import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ARCHITECTURE_FIGURES } from "./figures.ts";

// Unit tests run from the project root
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

function recount() {
  const routes = files("src/app/api").filter((f) => f.endsWith("/route.ts"));
  const handlers = routes
    .map((f) => readFileSync(f, "utf8").match(/^export (async )?function (GET|POST|PUT|PATCH|DELETE)\b/gm)?.length ?? 0)
    .reduce((a, b) => a + b, 0);
  const sqlFiles = [...files("src/db/migrations"), ...files("migrations")].filter((f) => f.endsWith(".sql"));
  const allSql = sqlFiles.map((f) => readFileSync(f, "utf8")).join("\n");
  const names = (re: RegExp) => new Set([...allSql.matchAll(re)].map((m) => m[2].toLowerCase()));
  const created = names(/create table (if not exists )?([a-z_]+)/gi);
  const dropped = names(/drop table (if exists )?([a-z_]+)/gi);
  const functions = readdirSync("netlify/functions").filter((f) => /\.m?[jt]s$/.test(f));
  return {
    apiRoutes: routes.length,
    apiHandlers: handlers,
    pages: files("src/app").filter((f) => f.endsWith("/page.tsx")).length,
    databaseTables: [...created].filter((t) => !dropped.has(t)).length,
    migrations: sqlFiles.length,
    serverFunctions: functions.length,
    scheduledJobs: functions.filter((f) => /schedule:/.test(readFileSync(join("netlify/functions", f), "utf8"))).length,
    unitTestFiles: [...files("src"), ...files("scripts")].filter((f) => f.endsWith(".test.ts")).length,
    e2eTestFiles: readdirSync("e2e/tests").filter((f) => f.endsWith(".spec.ts")).length,
  };
}

test("the architecture documents' figures match the code", () => {
  assert.deepEqual(
    { ...ARCHITECTURE_FIGURES },
    recount(),
    "Update src/lib/architecture/figures.ts and docs/SYSTEM_ARCHITECTURE.md with these numbers",
  );
});

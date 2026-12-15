/**
 * The platform's size, shown in the architecture documents (Admin → System
 * architecture and docs/SYSTEM_ARCHITECTURE.md).
 *
 * figures.test.ts recounts these from the code on every unit test run and
 * fails, with the right numbers, when they drift. Update them here (and in
 * the Markdown document) when it does.
 */
export const ARCHITECTURE_FIGURES = {
  /** route.ts files under src/app/api */
  apiRoutes: 359,
  /** exported GET/POST/PUT/PATCH/DELETE handlers in those files */
  apiHandlers: 471,
  /** page.tsx files under src/app */
  pages: 119,
  /** tables created by the migrations and never dropped (the live database matches) */
  databaseTables: 131,
  /** .sql files in src/db/migrations and migrations */
  migrations: 64,
  /** files in netlify/functions */
  serverFunctions: 8,
  /** of those, the ones that run on a schedule */
  scheduledJobs: 5,
  /** unit test files (*.test.ts) and end-to-end test files (e2e/tests/*.spec.ts) */
  unitTestFiles: 30,
  e2eTestFiles: 32,
} as const;

/** When the documents were last brought up to date */
export const ARCHITECTURE_UPDATED = "15 December 2026";

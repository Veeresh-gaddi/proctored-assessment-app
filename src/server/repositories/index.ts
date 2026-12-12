import fs from 'node:fs';
import path from 'node:path';
import type { Repositories } from './interfaces';
import { createInMemoryRepositories } from './memory';
import { createSqliteRepositories } from './sqlite';

const GLOBAL_REPOS_KEY = '__proctoredAssessmentRepos__';

type GlobalWithRepos = typeof globalThis & {
  [GLOBAL_REPOS_KEY]?: Repositories;
};

/**
 * Returns the singleton repository bundle, surviving Next.js hot reloads via globalThis.
 * Falls back to an in-memory singleton if better-sqlite3 cannot be loaded or initialized.
 */
export function getRepositories(): Repositories {
  const globalObj = globalThis as GlobalWithRepos;
  if (globalObj[GLOBAL_REPOS_KEY]) {
    return globalObj[GLOBAL_REPOS_KEY];
  }

  const configuredPath = process.env.DATABASE_PATH?.trim();
  if (configuredPath === 'memory') {
    const mem = createInMemoryRepositories();
    globalObj[GLOBAL_REPOS_KEY] = mem;
    return mem;
  }

  const dbPath =
    configuredPath && configuredPath.length > 0
      ? configuredPath
      : path.join(process.cwd(), 'data', 'assessment.db');

  try {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    // Dynamic require avoids bundler issues and enables graceful fallback to InMemory
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Database = require('better-sqlite3') as typeof import('better-sqlite3');
    const db = new Database(dbPath);
    const sqliteRepos = createSqliteRepositories(db);
    globalObj[GLOBAL_REPOS_KEY] = sqliteRepos;
    return sqliteRepos;
  } catch (err) {
    console.warn(
      '[repositories] SQLite initialization failed, falling back to InMemory singleton:',
      err instanceof Error ? err.message : String(err),
    );
    const mem = createInMemoryRepositories();
    globalObj[GLOBAL_REPOS_KEY] = mem;
    return mem;
  }
}

export function setRepositoriesForTesting(repos: Repositories | undefined): void {
  const globalObj = globalThis as GlobalWithRepos;
  if (repos) {
    globalObj[GLOBAL_REPOS_KEY] = repos;
  } else {
    delete globalObj[GLOBAL_REPOS_KEY];
  }
}

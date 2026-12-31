import { readFile } from 'node:fs/promises';
import { getPlatformProxy } from 'wrangler';
import type { Env } from '../../server/env';

/** Cloudflare's local D1 with the real tables, thrown away afterwards. */
export async function localDatabase() {
  const platform = await getPlatformProxy<Env>({ persist: false });
  const sql = await readFile('migrations/0001_second_knock.sql', 'utf8');
  for (const statement of sql.replace(/--.*$/gm, '').split(';').filter((part) => part.trim())) {
    await platform.env.DB.prepare(statement).run();
  }
  return platform;
}

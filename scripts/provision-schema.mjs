import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { postgresConnection } from './provision-connection.mjs';

const schema = fileURLToPath(new URL('../cloud/schema.sql', import.meta.url));

export async function provisionSchema({ env = process.env, connect } = {}) {
  const connection = postgresConnection(env);
  if (!connection) throw new Error('请将 Supabase 数据库连接到 Vercel 项目，然后重新部署。需要 POSTGRES_URL 或 DATABASE_URL。');
  const postgres = connect || (await import('postgres')).default;
  const db = postgres(connection.url, { ...connection.options, onnotice() {} });
  try {
    // The migration owns its BEGIN/COMMIT and transaction-scoped advisory lock.
    // The simple protocol allows the complete transaction on a Supavisor pooler.
    await db.file(schema).simple();
    const [result] = await db`
      select count(*)::int as protected_tables
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'moon_table_private'
        and c.relname in ('rooms', 'actions') and c.relkind = 'r' and c.relrowsecurity
    `;
    if (result.protected_tables !== 2) throw new Error('数据库表或行级访问设置未准备好。');
  } finally {
    await db.end({ timeout: 5 });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await provisionSchema();
    console.log('月下狼桌数据库已就绪。');
  } catch (error) {
    // Connection/driver errors may include SQL, host names or credentials.
    const code = /^[A-Z0-9_]{2,40}$/.test(error.code || '') ? ' (' + error.code + ')' : '';
    console.error('数据库初始化未完成' + code + '。请核实 Supabase 连接、数据库权限和 Vercel 环境变量，再重试部署。');
    process.exitCode = 1;
  }
}

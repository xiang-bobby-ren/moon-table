// Supabase's Marketplace binding is POSTGRES_URL. An explicit DATABASE_URL
// keeps existing deployments and independently hosted PostgreSQL compatible.
export function postgresConnection(env = process.env) {
  const value = env.DATABASE_URL || env.POSTGRES_URL;
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { throw new Error('数据库连接串格式无效。'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('数据库连接串需要使用 PostgreSQL 协议。');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const tls = url.searchParams.get('sslmode') || url.searchParams.get('ssl');
  const strict = tls === 'verify-full' || tls === 'verify-ca' || url.searchParams.get('sslrootcert') === 'system';
  // Driver-specific flags included by providers are not PostgreSQL startup
  // parameters. Forwarding them through postgres.js can break authentication.
  for (const key of ['pgbouncer', 'connection_limit', 'pool_timeout', 'workaround', 'supa', 'sslrootcert']) {
    url.searchParams.delete(key);
  }
  return {
    url: url.href,
    options: {
      max: 1,
      max_pipeline: 1,
      prepare: false,
      ssl: loopback && tls === 'disable' ? false : strict ? 'verify-full' : 'require',
      connect_timeout: 8,
      idle_timeout: 20
    }
  };
}

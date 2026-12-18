import postgres from "postgres";

export function postgresAccounts(url) {
  const ca = process.env.SHERPAI_ACCOUNTS_TLS_CA;
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    connect_timeout: 5,
    idle_timeout: 20,
    ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
  });
  function adapter(connection) {
    function query(statement, parameters) {
      // Translate the fixed SQLite statements in accounts.mjs for Postgres.
      // These substitutions also match inside SQL literals. Keep all variable
      // values in bound parameters and reserve question marks for placeholders.
      let index = 0;
      const qualified = statement
        .replace(
          /\b(accounts|gate_sessions|admission_windows|account_logins)\b/g,
          "sherpai_auth.$1",
        )
        .replace(/\?/g, () => "$" + ++index);
      return connection.unsafe(qualified, parameters);
    }
    return {
      async get(statement, ...parameters) {
        return (await query(statement, parameters))[0];
      },
      async run(statement, ...parameters) {
        const result = await query(statement, parameters);
        return { changes: Number(result.count ?? result.length ?? 0) };
      },
    };
  }
  return {
    ...adapter(sql),
    async initialize() {
      // Serialize first startup across serverless instances.
      await sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(73391301)`;
        await tx`CREATE TABLE IF NOT EXISTS sherpai_auth.accounts (
          id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          username text NOT NULL UNIQUE,
          password_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now()
        )`;
        await tx`CREATE TABLE IF NOT EXISTS sherpai_auth.gate_sessions (
          fingerprint text PRIMARY KEY,
          account_id integer NOT NULL REFERENCES sherpai_auth.accounts(id) ON DELETE CASCADE,
          expires_at bigint NOT NULL
        )`;
        await tx`CREATE INDEX IF NOT EXISTS gate_session_expiry ON sherpai_auth.gate_sessions (expires_at)`;
        await tx`CREATE INDEX IF NOT EXISTS gate_session_account ON sherpai_auth.gate_sessions (account_id)`;
        await tx`CREATE TABLE IF NOT EXISTS sherpai_auth.admission_windows (
          bucket text PRIMARY KEY,
          expires_at bigint NOT NULL,
          attempts integer NOT NULL
        )`;
      });
      // Gmail fields are optional. A permission or schema error here must not
      // block username and password sign-in for accounts that already exist.
      for (const statement of [
        sql`ALTER TABLE sherpai_auth.accounts ADD COLUMN IF NOT EXISTS email text`,
        sql`ALTER TABLE sherpai_auth.accounts ADD COLUMN IF NOT EXISTS google_sub text`,
        sql`ALTER TABLE sherpai_auth.accounts ADD COLUMN IF NOT EXISTS display_name text`,
        sql`CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_unique ON sherpai_auth.accounts (email) WHERE email IS NOT NULL`,
        sql`CREATE UNIQUE INDEX IF NOT EXISTS accounts_google_sub_unique ON sherpai_auth.accounts (google_sub) WHERE google_sub IS NOT NULL`,
        sql`CREATE TABLE IF NOT EXISTS sherpai_auth.account_logins (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          account_id integer NOT NULL REFERENCES sherpai_auth.accounts(id) ON DELETE CASCADE,
          provider text NOT NULL,
          email text,
          display_name text,
          created_at timestamptz NOT NULL DEFAULT now()
        )`,
      ]) {
        try {
          await statement;
        } catch {
          // The core account tables are already usable.
        }
      }
    },
    atomic(action) {
      return sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(73391302)`;
        return action(adapter(tx));
      });
    },
  };
}

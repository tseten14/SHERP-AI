import postgres from "postgres";

const [, , revision] = process.argv;
const url = process.env.MAP_PIPELINE_DATABASE_URL;
if (!url || !/^[a-f0-9]{24}$/.test(revision ?? ""))
  throw Error(
    "Usage: node --env-file=<env file> data-pipeline/select-release.ts <revision>",
  );

const sql = postgres(url, { max: 1, connect_timeout: 5 });
try {
  const [selected] = await sql`
    INSERT INTO ann_arbor.active_release (singleton, revision)
    SELECT true, id FROM ann_arbor.releases WHERE id = ${revision}
    ON CONFLICT (singleton) DO UPDATE SET revision = EXCLUDED.revision
    RETURNING revision
  `;
  if (!selected)
    throw Error("Release does not exist. The active revision was preserved.");
  console.log("Serving release " + selected.revision);
} finally {
  await sql.end();
}

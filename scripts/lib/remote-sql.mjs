// The test scripts' window into the database. The running server owns its embedded database, so the scripts
// send SQL to /api/admin/test-sql, which exists only when the server runs with ALLOW_TEST_HOOKS=1.
// Usage mirrors postgres.js: await sql`select … where x = ${v}`; sql.json(obj); await sql.end().
class Json {
  constructor(v) {
    this.v = v;
  }
}

export function remoteSql(base, password = process.env.ADMIN_PASSWORD) {
  let cookie = "";
  async function login() {
    const r = await fetch(base + "/api/admin/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!r.ok) throw new Error(`test hook login failed (${r.status}): is ADMIN_PASSWORD right?`);
    cookie = r.headers.get("set-cookie").split(";")[0];
  }
  const sql = async (strings, ...values) => {
    const params = [];
    let text = strings[0];
    values.forEach((v, i) => {
      const p = v instanceof Json ? JSON.stringify(v.v) : v instanceof Date ? v.toISOString() : v === undefined ? null : v;
      text += `$${params.push(p)}` + strings[i + 1];
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!cookie) await login();
      const r = await fetch(base + "/api/admin/test-sql", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ text, params }),
      });
      if (r.status === 401) {
        cookie = "";
        continue;
      }
      if (r.status === 404) throw new Error("Test hooks are off. Start the server with ALLOW_TEST_HOOKS=1 to run the tests.");
      const data = await r.json();
      if (!r.ok) throw new Error(`${data.error}\n  in: ${text}`);
      const rows = data.rows;
      rows.count = data.count;
      return rows;
    }
    throw new Error("test hook: could not sign in");
  };
  sql.json = (v) => new Json(v);
  sql.end = async () => {};
  return sql;
}

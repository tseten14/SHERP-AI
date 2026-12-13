// Exercise real Express, Passport and session middleware against an isolated DB adapter.
const assert = require('node:assert/strict');
const test = require('node:test');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');

test('contacts sessions require provisioned credentials and end on logout', async (t) => {
  const password = randomBytes(20).toString('hex');
  const db = require.resolve('../db/connection');
  const id = new ObjectId();
  const contacts = {
    findOne: async ({ _id }) => {
      assert.ok(_id instanceof ObjectId);
      return id.equals(_id) ? { _id, Firstname: 'Fixture' } : null;
    },
  };
  require.cache[db] = { id: db, filename: db, loaded: true,
    exports: { dbReady: Promise.resolve(), getContacts: () => contacts } };
  process.env.NODE_ENV = 'production';
  process.env.TRAFFIC_ADMIN_USERNAME = 'local-test-user';
  process.env.TRAFFIC_ADMIN_PASSWORD_HASH = bcrypt.hashSync(password, 4);
  delete process.env.TRAFFIC_SESSION_SECRET;
  async function startApp() {
    // Each simulated restart gets a fresh Passport registry and routes.
    for (const id of ['passport', '../routes/index', '../index'])
      delete require.cache[require.resolve(id)];
    const app = require('../index');
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    return 'http://127.0.0.1:' + server.address().port;
  }
  async function login(url, value) {
    return fetch(url + '/api/auth/login', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: process.env.TRAFFIC_ADMIN_USERNAME, password: value }) });
  }
  const unconfigured = await startApp();
  assert.equal((await login(unconfigured, password)).status, 401);
  process.env.TRAFFIC_SESSION_SECRET = randomBytes(48).toString('hex');
  const url = await startApp();
  assert.equal((await login(url, 'incorrect')).status, 401);
  const signed = await login(url, password);
  assert.equal(signed.status, 200);
  const headers = { cookie: signed.headers.get('set-cookie').split(';')[0] };
  const me = async () => (await fetch(url + '/api/auth/me', { headers })).json();
  assert.deepEqual(await me(), { user: true });
  const contact = await fetch(url + '/api/contacts/' + id.toHexString(), { headers });
  assert.equal(contact.status, 200);
  assert.deepEqual(await contact.json(), {
    contact: { id: id.toHexString(), Firstname: 'Fixture' },
  });
  assert.equal(
    (await fetch(url + '/api/contacts/invalid-id', { headers })).status,
    400,
  );
  assert.equal((await fetch(url + '/api/auth/logout', { method:'POST', headers })).status, 200);
  assert.deepEqual(await me(), { user:null });
});

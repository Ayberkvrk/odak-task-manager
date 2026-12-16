// Loads the Express app with a fake Supabase client, so tests need no
// network, no Supabase project and no secrets.
const path = require('node:path');

const VALID_TOKEN = 'valid-token';
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'user@example.com' };

// Records every query so tests can check what the API asked Supabase for.
function createFakeSupabase() {
    const fake = {
        calls: [],
        nextResult: { data: [], error: null },
        auth: {
            async getUser(token) {
                if (token === VALID_TOKEN) return { data: { user: USER }, error: null };
                return { data: { user: null }, error: { message: 'invalid token' } };
            },
            async signUp(args) {
                fake.calls.push({ method: 'signUp', args });
                return { data: { user: { email: args.email } }, error: null };
            },
            async signInWithPassword(args) {
                fake.calls.push({ method: 'signInWithPassword', args });
                if (args.password !== 'correct-password') {
                    return { data: {}, error: { message: 'Invalid login credentials' } };
                }
                return { data: { session: { access_token: VALID_TOKEN } }, error: null };
            },
        },
        from(table) {
            const query = { table, steps: [] };
            fake.calls.push(query);
            const builder = new Proxy({}, {
                get(_, name) {
                    if (name === 'then') {
                        return (resolve, reject) => Promise.resolve(fake.nextResult).then(resolve, reject);
                    }
                    return (...args) => {
                        query.steps.push([name, ...args]);
                        return builder;
                    };
                },
            });
            return builder;
        },
    };
    return fake;
}

function loadApp() {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_KEY = 'test-key';
    delete process.env.FIREBASE_SERVICE_ACCOUNT;

    const fake = createFakeSupabase();
    const supabasePath = require.resolve('@supabase/supabase-js');
    require.cache[supabasePath] = {
        id: supabasePath,
        filename: supabasePath,
        loaded: true,
        exports: { createClient: () => fake },
    };

    const indexPath = path.join(__dirname, '..', 'index.js');
    delete require.cache[indexPath];
    const app = require(indexPath);
    return { app, fake };
}

// Starts the app on a random port and returns a small fetch helper.
async function startServer(app) {
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    async function request(method, url, { body, token, cookie } = {}) {
        const headers = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (token) headers.Authorization = `Bearer ${token}`;
        if (cookie) headers.Cookie = cookie;
        const response = await fetch(base + url, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        return { status: response.status, headers: response.headers, json, text };
    }

    return { request, close: () => new Promise((resolve) => server.close(resolve)) };
}

module.exports = { loadApp, startServer, VALID_TOKEN, USER };

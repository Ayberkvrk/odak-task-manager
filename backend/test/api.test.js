const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { loadApp, startServer, VALID_TOKEN, USER } = require('./helpers');

let fake;
let server;

before(async () => {
    const loaded = loadApp();
    fake = loaded.fake;
    server = await startServer(loaded.app);
});

after(() => server.close());

beforeEach(() => {
    fake.calls.length = 0;
    fake.nextResult = { data: [], error: null };
});

const lastQuery = () => fake.calls.filter((call) => call.table).at(-1);
const hasStep = (query, ...step) =>
    query.steps.some((s) => JSON.stringify(s) === JSON.stringify(step));

test('health route responds', async () => {
    const res = await server.request('GET', '/');
    assert.equal(res.status, 200);
});

describe('authentication', () => {
    test('rejects requests without a token', async () => {
        const res = await server.request('GET', '/api/todos');
        assert.equal(res.status, 401);
    });

    test('rejects an invalid token', async () => {
        const res = await server.request('GET', '/api/todos', { token: 'wrong' });
        assert.equal(res.status, 401);
    });

    test('accepts a Bearer token', async () => {
        const res = await server.request('GET', '/api/auth/user', { token: VALID_TOKEN });
        assert.equal(res.status, 200);
        assert.equal(res.json.user.id, USER.id);
    });

    test('accepts the access_token cookie', async () => {
        const res = await server.request('GET', '/api/auth/user', { cookie: `access_token=${VALID_TOKEN}` });
        assert.equal(res.status, 200);
    });

    test('login sets an httpOnly cookie', async () => {
        const res = await server.request('POST', '/api/auth/login', {
            body: { email: USER.email, password: 'correct-password' },
        });
        assert.equal(res.status, 200);
        const cookie = res.headers.get('set-cookie');
        assert.match(cookie, /access_token=valid-token/);
        assert.match(cookie, /HttpOnly/);
    });

    test('login with a wrong password fails', async () => {
        const res = await server.request('POST', '/api/auth/login', {
            body: { email: USER.email, password: 'nope' },
        });
        assert.equal(res.status, 400);
    });

    test('login requires email and password', async () => {
        const res = await server.request('POST', '/api/auth/login', { body: {} });
        assert.equal(res.status, 400);
    });
});

describe('signup validation', () => {
    test('invalid email returns 400 with a readable message', async () => {
        const res = await server.request('POST', '/api/auth/signup', {
            body: { email: 'not-an-email', password: 'secret1', fullName: 'Test User' },
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'Geçerli bir e-posta adresi giriniz.');
    });

    test('short password returns 400', async () => {
        const res = await server.request('POST', '/api/auth/signup', {
            body: { email: 'a@b.com', password: '123', fullName: 'Test User' },
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'Şifre en az 6 karakter olmalıdır.');
    });

    test('valid signup reaches Supabase', async () => {
        const res = await server.request('POST', '/api/auth/signup', {
            body: { email: 'a@b.com', password: 'secret1', fullName: 'Test User' },
        });
        assert.equal(res.status, 200);
        assert.equal(fake.calls[0].method, 'signUp');
    });
});

describe('todos', () => {
    const validTask = { task_name: 'Write tests', task_status: 'Bekliyor' };

    test('list is scoped to the signed-in user', async () => {
        fake.nextResult = { data: [{ id: 't1' }], error: null };
        const res = await server.request('GET', '/api/todos', { token: VALID_TOKEN });
        assert.equal(res.status, 200);
        assert.deepEqual(res.json, [{ id: 't1' }]);
        assert.ok(hasStep(lastQuery(), 'eq', 'user_id', USER.id));
    });

    test('create uses the user id from the token, not from the body', async () => {
        fake.nextResult = { data: [{ id: 't1', ...validTask }], error: null };
        const res = await server.request('POST', '/api/todos', {
            token: VALID_TOKEN,
            body: { ...validTask, user_id: 'someone-else' },
        });
        assert.equal(res.status, 200);
        const insert = lastQuery().steps.find((s) => s[0] === 'insert');
        assert.equal(insert[1][0].user_id, USER.id);
    });

    test('empty task name returns 400', async () => {
        const res = await server.request('POST', '/api/todos', {
            token: VALID_TOKEN,
            body: { ...validTask, task_name: '' },
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'Görev adı boş olamaz.');
    });

    test('unknown status returns 400', async () => {
        const res = await server.request('POST', '/api/todos', {
            token: VALID_TOKEN,
            body: { ...validTask, task_status: 'Done' },
        });
        assert.equal(res.status, 400);
    });

    test('invalid category id returns 400', async () => {
        const res = await server.request('POST', '/api/todos', {
            token: VALID_TOKEN,
            body: { ...validTask, category_id: 'abc' },
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'Geçersiz kategori id');
    });

    test('update and delete only touch the user\'s own rows', async () => {
        fake.nextResult = { data: [{ id: 't1' }], error: null };
        await server.request('PUT', '/api/todos/t1', { token: VALID_TOKEN, body: { task_status: 'Tamamlandı' } });
        assert.ok(hasStep(lastQuery(), 'eq', 'user_id', USER.id));

        await server.request('DELETE', '/api/todos/t1', { token: VALID_TOKEN });
        const query = lastQuery();
        assert.ok(hasStep(query, 'eq', 'id', 't1'));
        assert.ok(hasStep(query, 'eq', 'user_id', USER.id));
    });

    test('Supabase errors are returned as 400', async () => {
        fake.nextResult = { data: null, error: { message: 'db error' } };
        const res = await server.request('GET', '/api/todos', { token: VALID_TOKEN });
        assert.equal(res.status, 400);
        assert.equal(res.json.error, 'db error');
    });
});

describe('categories', () => {
    test('name and color are required', async () => {
        const res = await server.request('POST', '/api/categories', {
            token: VALID_TOKEN,
            body: { name: 'Work' },
        });
        assert.equal(res.status, 400);
    });

    test('create is scoped to the signed-in user', async () => {
        fake.nextResult = { data: [{ id: 'c1', name: 'Work', color: '#ff0000' }], error: null };
        const res = await server.request('POST', '/api/categories', {
            token: VALID_TOKEN,
            body: { name: 'Work', color: '#ff0000' },
        });
        assert.equal(res.status, 200);
        const insert = lastQuery().steps.find((s) => s[0] === 'insert');
        assert.equal(insert[1][0].user_id, USER.id);
    });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Logs = require('../log-sync.js');

function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k)
  };
}

function decodeContent(b64) {
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

function mockGithub(opts) {
  opts = opts || {};
  const files = new Map(Object.entries(opts.files || {}));
  const calls = [];
  let failPuts = opts.failPuts || 0;
  const fetch = async (url, init) => {
    const u = new URL(url);
    const marker = '/contents/';
    const i = u.pathname.indexOf(marker);
    const repoPath = decodeURIComponent(u.pathname.slice(i + marker.length));
    const method = (init && init.method) || 'GET';
    calls.push({ method, path: repoPath });
    if (opts.offline) {
      const e = new Error('offline');
      e.net = true;
      throw e;
    }
    if (method === 'GET') {
      if (repoPath.endsWith('/sessions') || repoPath === 'sessions' || repoPath.endsWith('/food') || repoPath.endsWith('/alcohol')) {
        const prefix = repoPath + '/';
        const listing = [...files.keys()].filter(p => p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).map(p => ({ name: p.slice(prefix.length), path: p, type: 'file' }));
        if (!listing.length && ![...files.keys()].some(p => p.startsWith(prefix))) {
          return jsonRes(404, { message: 'Not Found' });
        }
        return jsonRes(200, listing);
      }
      if (!files.has(repoPath)) return jsonRes(404, { message: 'Not Found' });
      const body = files.get(repoPath);
      return jsonRes(200, { sha: body.sha, content: Buffer.from(JSON.stringify(body.json), 'utf8').toString('base64'), path: repoPath });
    }
    if (method === 'PUT') {
      if (failPuts > 0) {
        failPuts--;
        return jsonRes(500, { message: 'fail' });
      }
      const payload = JSON.parse(init.body);
      const exists = files.get(repoPath);
      if (exists && !payload.sha) return jsonRes(422, { message: 'sha required' });
      if (exists && payload.sha && payload.sha !== exists.sha) return jsonRes(409, { message: 'conflict' });
      const json = decodeContent(payload.content);
      const sha = 'sha-' + repoPath + '-' + (calls.length);
      files.set(repoPath, { sha, json });
      return jsonRes(exists ? 200 : 201, { content: { path: repoPath, sha } });
    }
    return jsonRes(405, { message: 'no' });
  };
  function jsonRes(status, obj) {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => obj
    };
  }
  return { files, calls, fetch, setFailPuts: n => { failPuts = n; } };
}

function clientFor(mock, uid) {
  return Logs.createGithub({
    repo: 'tinofavetto/sportify-logs',
    fetch: mock.fetch,
    getToken: () => 'test-token-not-real',
    getUid: () => uid || 'tino'
  });
}

test('food and alcohol payloads keep a stable path when the date changes', () => {
  const food = Logs.foodRecord({
    id: 'food-1', date: '2026-04-12', time: '12:30', what: 'Fiktive Suppe', protein: 20, healthy: true, homeCooked: true, updatedAt: '2026-04-12T10:00:00.000Z'
  });
  const moved = Logs.foodRecord({
    id: 'food-1', date: '2026-04-13', time: '12:30', what: 'Fiktive Suppe', protein: 20, healthy: true, homeCooked: false, updatedAt: '2026-04-13T08:00:00.000Z'
  }, food);
  assert.equal(food.path, 'food/food-1.json');
  assert.equal(moved.path, 'food/food-1.json');
  assert.equal(moved.date, '2026-04-13');
  const alc = Logs.alcoholRecord({ id: 'alc-1', date: '2026-04-12', drinks: 1, updatedAt: '2026-04-12T19:00:00.000Z' });
  const alc2 = Logs.alcoholRecord({ id: 'alc-1', date: '2026-04-11', drinks: 2, updatedAt: '2026-04-12T20:00:00.000Z' }, alc);
  assert.equal(alc2.path, 'alcohol/alc-1.json');
});

test('legacy nutrition keeps unknown fields null', () => {
  const rec = Logs.legacyRecord('2026-04-10', { kcal: 1800, protein: 120, meals: [{ name: 'Fiktive Bowl', kcal: 400, protein: 30 }], src: 'manuell' }, '2026-04-10T18:00:00.000Z');
  assert.equal(rec.legacy, true);
  assert.equal(rec.healthy, null);
  assert.equal(rec.homeCooked, null);
  assert.equal(rec.what, null);
  assert.equal(rec.path, 'food/legacy-2026-04-10.json');
  assert.equal(rec.kcal, 1800);
});

test('create, edit, delete food and alcohol through the mocked GitHub API', async () => {
  const mock = mockGithub();
  const gh = clientFor(mock, 'tino');
  const storage = memoryStorage();
  const key = 'q';
  const food = Logs.foodRecord({ id: 'food-1', date: '2026-04-12', time: '08:15', what: 'Fiktiver Skyr', protein: 25, healthy: true, homeCooked: false, updatedAt: '2026-04-12T06:15:00.000Z' });
  Logs.enqueue(storage, key, { kind: 'food', id: food.id, path: food.path, payload: Logs.publicPayload(food, 'test'), updatedAt: food.updatedAt });
  let r = await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(r.ok, 1);
  assert.equal(mock.files.get('food/food-1.json').json.what, 'Fiktiver Skyr');
  assert.equal(mock.files.get('food/food-1.json').json.deleted, false);

  const edited = Logs.foodRecord({ id: 'food-1', date: '2026-04-13', time: '08:15', what: 'Fiktiver Skyr mit Beeren', protein: 27, healthy: true, homeCooked: false, updatedAt: '2026-04-13T07:00:00.000Z' }, food);
  Logs.enqueue(storage, key, { kind: 'food', id: edited.id, path: edited.path, payload: Logs.publicPayload(edited, 'test'), updatedAt: edited.updatedAt });
  r = await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(r.ok, 1);
  assert.equal(mock.files.get('food/food-1.json').json.date, '2026-04-13');
  assert.equal(mock.files.get('food/food-1.json').json.updatedAt, '2026-04-13T07:00:00.000Z');
  assert.equal([...mock.files.keys()].filter(p => p.startsWith('food/')).length, 1);

  const deleted = Logs.markDeleted(edited, '2026-04-13T07:05:00.000Z');
  Logs.enqueue(storage, key, { kind: 'food', id: deleted.id, path: deleted.path, payload: Logs.publicPayload(deleted, 'test'), updatedAt: deleted.updatedAt });
  r = await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(mock.files.get('food/food-1.json').json.deleted, true);
  assert.equal(mock.files.has('food/food-1.json'), true);

  const alc = Logs.alcoholRecord({ id: 'alc-1', date: '2026-04-12', drinks: 2, updatedAt: '2026-04-12T19:00:00.000Z' });
  Logs.enqueue(storage, key, { kind: 'alcohol', id: alc.id, path: alc.path, payload: Logs.publicPayload(alc, 'test'), updatedAt: alc.updatedAt });
  await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(mock.files.get('alcohol/alc-1.json').json.drinks, 2);
});

test('failed upload stays queued and retry keeps the original updatedAt', async () => {
  const mock = mockGithub({ failPuts: 1 });
  const gh = clientFor(mock);
  const storage = memoryStorage();
  const key = 'q';
  const food = Logs.foodRecord({ id: 'food-retry', date: '2026-04-12', time: '09:00', what: 'Fiktives Brot', protein: null, healthy: false, homeCooked: true, updatedAt: '2026-04-12T07:00:00.000Z' });
  Logs.enqueue(storage, key, { kind: 'food', id: food.id, path: food.path, payload: Logs.publicPayload(food, 'test'), updatedAt: food.updatedAt });
  let r = await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(r.failed, 1);
  assert.equal(r.pending, 1);
  assert.equal(Logs.readQueue(storage, key)['food:food-retry'].updatedAt, '2026-04-12T07:00:00.000Z');
  r = await Logs.flushQueue({ storage, key, github: gh });
  assert.equal(r.ok, 1);
  assert.equal(r.pending, 0);
  assert.equal(mock.files.get('food/food-retry.json').json.updatedAt, '2026-04-12T07:00:00.000Z');
});

test('training backfill skips seed, empty, injected, already remote, and already sent days', () => {
  const remote = Logs.remoteSessionDates([
    { name: '2026-04-13-fiktiv-a-aaaaaa.json' },
    { name: '_test.json' }
  ]);
  assert.equal(remote.has('2026-04-13'), true);
  const logged = { saved: '2026-04-14T06:00:00.000Z', sets: { press: [{ done: true, at: 1, w: 40, r: 8 }] } };
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-14', logged, remote, {}), true);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-13', logged, remote, {}), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-14', { ...logged, seed: true }, remote, {}), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-14', { type: 'A' }, remote, {}), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-14', { ...logged, sentAt: '2026-04-14T06:01:00.000Z' }, remote, {}), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-10', { coach: 'von aussen', sets: { press: [{ done: true, w: 40, r: 8 }] } }, remote, { seedDate: '2026-04-11' }), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-15', { coach: 'garmin', cardio: { done: true, walkMin: 30 } }, remote, {}), false);
  assert.equal(Logs.shouldBackfillTrainingDay('2026-04-16', { cardio: { done: true, walkMin: 30 } }, remote, {}), true);
});

test('backfill createOnly never overwrites an existing remote session', async () => {
  const existing = { app: 'sportify', session: { date: '2026-04-13', id: 'keep-me' } };
  const mock = mockGithub({ files: { 'sessions/2026-04-13-fiktiv-a-aaaaaa.json': { sha: 'old', json: existing } } });
  const gh = clientFor(mock);
  const listing = await gh.list('sessions');
  const remote = Logs.remoteSessionDates(listing);
  assert.equal(remote.has('2026-04-13'), true);
  const put = await gh.put('sessions/2026-04-13-other.json', { session: { date: '2026-04-13', id: 'new' } }, 'should skip', { createOnly: true });
  // different path may be created; same path must skip
  const skip = await gh.put('sessions/2026-04-13-fiktiv-a-aaaaaa.json', { session: { id: 'overwrite' } }, 'no', { createOnly: true });
  assert.equal(skip.skipped, true);
  assert.equal(mock.files.get('sessions/2026-04-13-fiktiv-a-aaaaaa.json').json.session.id, 'keep-me');
  assert.equal(put.skipped, false);
});

test('Steffi writes stay under users/steffi and do not touch Tino folders', async () => {
  const mock = mockGithub();
  const gh = clientFor(mock, 'steffi');
  const food = Logs.foodRecord({ id: 'food-s1', date: '2026-04-12', time: '12:00', what: 'Fiktiver Salat', protein: 12, healthy: true, homeCooked: true, updatedAt: '2026-04-12T10:00:00.000Z' });
  await gh.put(food.path, Logs.publicPayload(food, 'test'), 'steffi food');
  assert.equal(mock.files.has('users/steffi/food/food-s1.json'), true);
  assert.equal(mock.files.has('food/food-s1.json'), false);
  assert.equal(Logs.uPath('steffi', 'alcohol/x.json'), 'users/steffi/alcohol/x.json');
  assert.equal(Logs.uPath('tino', 'alcohol/x.json'), 'alcohol/x.json');
});

test('example files and docs stay fictional and the app wires the new sync', () => {
  const root = path.join(__dirname, '..');
  const food = JSON.parse(fs.readFileSync(path.join(root, 'examples/food-fictional.json'), 'utf8'));
  const alc = JSON.parse(fs.readFileSync(path.join(root, 'examples/alcohol-fictional.json'), 'utf8'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const docs = fs.readFileSync(path.join(root, 'docs/sportify-logs.md'), 'utf8');
  assert.equal(food.kind, 'sportify-food');
  assert.equal(alc.kind, 'sportify-alcohol');
  assert.match(food.what, /Fiktiv/);
  assert.match(html, /foodDraft/);
  assert.match(html, /alcohol/);
  assert.match(html, /sportify\.logq/);
  assert.match(docs, /users\/steffi/);
  assert.doesNotMatch(html, /github_pat_[A-Za-z0-9]/);
  assert.doesNotMatch(docs, /ghp_|github_pat_/);
});

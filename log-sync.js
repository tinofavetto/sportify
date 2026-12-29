/* Sportify log sync: food, alcohol, legacy nutrition, training backfill.
   Browser + Node. No tokens live here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SportifyLogs = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_RE = /^\d{2}:\d{2}$/;

  function uPath(uid, p) {
    return !uid || uid === 'tino' ? p : 'users/' + uid + '/' + p;
  }

  function newId(prefix, nowMs, rand) {
    const t = (nowMs == null ? Date.now() : nowMs).toString(36);
    const r = (rand == null ? Math.random() : rand).toString(36).slice(2, 8);
    return prefix + '-' + t + '-' + r;
  }

  function foodPath(id) { return 'food/' + id + '.json'; }
  function alcoholPath(id) { return 'alcohol/' + id + '.json'; }
  function legacyId(date) { return 'legacy-' + date; }
  function legacyPath(date) { return foodPath(legacyId(date)); }

  function isoNow(d) { return (d instanceof Date ? d : new Date()).toISOString(); }

  function foodRecord(input, prev) {
    const id = (prev && prev.id) || input.id;
    const path = (prev && prev.path) || input.path || foodPath(id);
    return {
      kind: 'sportify-food',
      id,
      path,
      date: input.date,
      time: input.time || null,
      what: input.what == null ? null : String(input.what),
      protein: input.protein == null || input.protein === '' ? null : Number(input.protein),
      healthy: input.healthy == null ? null : !!input.healthy,
      homeCooked: input.homeCooked == null ? null : !!input.homeCooked,
      legacy: false,
      deleted: !!input.deleted,
      updatedAt: input.updatedAt,
      kcal: null,
      meals: null
    };
  }

  function alcoholRecord(input, prev) {
    const id = (prev && prev.id) || input.id;
    const path = (prev && prev.path) || input.path || alcoholPath(id);
    return {
      kind: 'sportify-alcohol',
      id,
      path,
      date: input.date,
      drinks: Math.max(0, Math.round(Number(input.drinks) || 0)),
      deleted: !!input.deleted,
      updatedAt: input.updatedAt
    };
  }

  function legacyRecord(date, nutrition, updatedAt, prev) {
    const n = nutrition || {};
    const id = (prev && prev.id) || legacyId(date);
    const path = (prev && prev.path) || legacyPath(date);
    return {
      kind: 'sportify-food',
      id,
      path,
      date,
      time: null,
      what: null,
      protein: n.protein == null ? null : Number(n.protein),
      healthy: null,
      homeCooked: null,
      legacy: true,
      deleted: false,
      updatedAt,
      kcal: n.kcal == null ? null : Number(n.kcal),
      meals: Array.isArray(n.meals) ? n.meals.map(m => ({
        name: m && m.name != null ? String(m.name) : null,
        kcal: m && m.kcal == null ? null : Number(m.kcal),
        protein: m && m.protein == null ? null : Number(m.protein)
      })) : null,
      src: n.src || null
    };
  }

  function publicPayload(rec, appVer) {
    const out = { ...rec };
    delete out.path;
    out.app = 'sportify';
    out.version = appVer || null;
    return out;
  }

  function markDeleted(rec, updatedAt) {
    return { ...rec, deleted: true, updatedAt };
  }

  function hasDoneSets(dy) {
    return !!(dy && dy.sets && Object.values(dy.sets).some(arr => (arr || []).some(s => s && s.done)));
  }

  function hasUserTimedSets(dy) {
    return !!(dy && dy.sets && Object.values(dy.sets).some(arr => (arr || []).some(s => s && s.done && s.at)));
  }

  function hasLoggedWorkout(dy) {
    if (!dy || typeof dy !== 'object') return false;
    if (hasDoneSets(dy)) return true;
    if (dy.cardio && dy.cardio.done) return true;
    if (dy.interval && dy.interval.done) return true;
    if (dy.free && Object.values(dy.free).some(p => p && (p.done || p.min))) return true;
    return false;
  }

  function remoteSessionDates(listing) {
    const dates = new Set();
    for (const item of listing || []) {
      const name = item && (item.name || item.path || '');
      const base = String(name).split('/').pop();
      if (!base || base === '_test.json' || base === '.gitkeep') continue;
      const m = base.match(/^(\d{4}-\d{2}-\d{2})-/);
      if (m) dates.add(m[1]);
    }
    return dates;
  }

  /* Backfill only real phone logs that are missing remotely.
     Skip seed/import history, empty days, already-sent days, and any date
     that already has a sessions/ file. Days injected from an outside update
     usually have coach text and no saved/sid/user timestamps — skip those. */
  function shouldBackfillTrainingDay(date, dy, remoteDates, opts) {
    opts = opts || {};
    if (!DATE_RE.test(date) || !dy) return false;
    if (dy.seed) return false;
    if (opts.seedDate && date <= opts.seedDate && !dy.saved && !dy.sid) return false;
    if (remoteDates && remoteDates.has(date)) return false;
    if (dy.sentAt) return false;
    if (opts.outboxDates && opts.outboxDates.has(date)) return false;
    if (!hasLoggedWorkout(dy)) return false;
    if (dy.saved || dy.sid || dy.ghPath) return true;
    if (hasUserTimedSets(dy)) return true;
    if ((dy.cardio && dy.cardio.done) || (dy.interval && dy.interval.done)) {
      if (dy.coach && !dy.saved && !dy.sid) return false;
      return true;
    }
    if (dy.coach && !dy.saved && !dy.sid) return false;
    return false;
  }

  function queueKey(kind, id) { return kind + ':' + id; }

  function readQueue(storage, key) {
    try { return JSON.parse(storage.getItem(key) || '{}') || {}; } catch (e) { return {}; }
  }
  function writeQueue(storage, key, q) {
    const empty = !q || !Object.keys(q).length;
    if (empty) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(q));
  }

  function enqueue(storage, key, item) {
    const q = readQueue(storage, key);
    q[queueKey(item.kind, item.id)] = item;
    writeQueue(storage, key, q);
    return q;
  }

  function dequeue(storage, key, kind, id) {
    const q = readQueue(storage, key);
    delete q[queueKey(kind, id)];
    writeQueue(storage, key, q);
    return q;
  }

  function createGithub(opts) {
    const repo = opts.repo;
    const fetchFn = opts.fetch;
    const getToken = opts.getToken;
    const getUid = opts.getUid || (() => 'tino');

    function headers(extra) {
      return {
        Authorization: 'Bearer ' + getToken(),
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(extra || {})
      };
    }

    function url(path, q) {
      const full = uPath(getUid(), path).split('/').map(encodeURIComponent).join('/');
      return 'https://api.github.com/repos/' + repo + '/contents/' + full + (q || '');
    }

    async function request(path, opt, q) {
      return fetchFn(url(path, q), { cache: 'no-store', ...(opt || {}), headers: headers(opt && opt.body ? { 'Content-Type': 'application/json' } : {}) });
    }

    async function getJson(path) {
      const r = await request(path, { method: 'GET' }, '?ref=main');
      if (r.status === 404) return null;
      if (!r.ok) { const e = new Error('GitHub GET ' + r.status); e.status = r.status; throw e; }
      return r.json();
    }

    async function list(path) {
      const r = await request(path, { method: 'GET' }, '?ref=main');
      if (r.status === 404) return [];
      if (!r.ok) { const e = new Error('GitHub LIST ' + r.status); e.status = r.status; throw e; }
      const j = await r.json();
      return Array.isArray(j) ? j : [];
    }

    function b64(obj) {
      const str = JSON.stringify(obj, null, 1) + '\n';
      if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf8').toString('base64');
      const u = new TextEncoder().encode(str);
      let bin = '';
      for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return btoa(bin);
    }

    async function put(path, obj, message, putOpts) {
      putOpts = putOpts || {};
      for (let attempt = 0; attempt < 2; attempt++) {
        let sha;
        const g = await request(path, { method: 'GET' }, '?ref=main');
        if (g.ok) {
          if (putOpts.createOnly) return { skipped: true, reason: 'exists' };
          try { sha = (await g.json()).sha; } catch (e) {}
        } else if (g.status !== 404) {
          const e = new Error('GitHub GET ' + g.status); e.status = g.status; throw e;
        }
        const r = await request(path, {
          method: 'PUT',
          body: JSON.stringify({ message, content: b64(obj), branch: 'main', ...(sha ? { sha } : {}) })
        });
        if (r.ok) return { skipped: false, status: r.status };
        if (putOpts.createOnly && (r.status === 409 || r.status === 422)) return { skipped: true, reason: 'exists' };
        if ((r.status === 409 || r.status === 422) && attempt === 0) continue;
        const e = new Error('GitHub PUT ' + r.status); e.status = r.status; throw e;
      }
    }

    return { url, getJson, list, put, uPath: p => uPath(getUid(), p) };
  }

  async function flushQueue(opts) {
    const storage = opts.storage;
    const key = opts.key;
    const github = opts.github;
    const q = readQueue(storage, key);
    const ids = Object.keys(q);
    let ok = 0, failed = 0, lastError = null;
    for (const k of ids) {
      const item = q[k];
      try {
        await github.put(item.path, item.payload, item.message || ('Sportify ' + item.kind + ' ' + item.id), { createOnly: !!item.createOnly });
        dequeue(storage, key, item.kind, item.id);
        ok++;
        if (opts.onSuccess) opts.onSuccess(item);
      } catch (e) {
        failed++;
        lastError = e;
        if (e && (e.net || e.status === 0)) break;
      }
    }
    return { ok, failed, lastError, pending: Object.keys(readQueue(storage, key)).length };
  }

  function validateFoodInput(input) {
    if (!input || !DATE_RE.test(input.date)) return 'Datum fehlt.';
    if (input.time && !TIME_RE.test(input.time)) return 'Uhrzeit ungültig.';
    if (!input.what || !String(input.what).trim()) return 'Bitte eintragen, was gegessen wurde.';
    if (input.healthy !== true && input.healthy !== false) return 'Bitte gesund: ja oder nein.';
    if (input.homeCooked !== true && input.homeCooked !== false) return 'Bitte selbst gekocht: ja oder nein.';
    if (input.protein != null && input.protein !== '' && (isNaN(Number(input.protein)) || Number(input.protein) < 0)) return 'Eiweiß ungültig.';
    return null;
  }

  function validateAlcoholInput(input) {
    if (!input || !DATE_RE.test(input.date)) return 'Datum fehlt.';
    if (input.drinks == null || input.drinks === '' || isNaN(Number(input.drinks)) || Number(input.drinks) < 0) return 'Anzahl Getränke fehlt.';
    return null;
  }

  return {
    DATE_RE, TIME_RE, uPath, newId, foodPath, alcoholPath, legacyId, legacyPath, isoNow,
    foodRecord, alcoholRecord, legacyRecord, publicPayload, markDeleted,
    hasLoggedWorkout, hasDoneSets, hasUserTimedSets, remoteSessionDates, shouldBackfillTrainingDay,
    queueKey, readQueue, writeQueue, enqueue, dequeue, createGithub, flushQueue,
    validateFoodInput, validateAlcoholInput
  };
});

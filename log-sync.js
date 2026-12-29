/* Sportify log sync: food, alcohol, legacy nutrition, training backfill.
   Browser + Node. No tokens live here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SportifyLogs = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_RE = /^\d{2}:\d{2}$/;
  const GARMIN_NOTE = /von garmin übernommen/i;

  function uPath(uid, p) {
    return !uid || uid === 'tino' ? p : 'users/' + uid + '/' + p;
  }

  function newId(prefix, nowMs, rand) {
    const t = (nowMs == null ? Date.now() : nowMs).toString(36);
    const r = (rand == null ? Math.random() : rand).toString(36).slice(2, 8);
    return prefix + '-' + t + '-' + r;
  }

  function monthOf(date) {
    return DATE_RE.test(date) ? date.slice(0, 7) : 'unknown';
  }

  function foodPath(id, date) { return 'food/' + monthOf(date) + '/' + id + '.json'; }
  function alcoholPath(id, date) { return 'alcohol/' + monthOf(date) + '/' + id + '.json'; }
  function legacyId(date) { return 'legacy-' + date; }
  function legacyPath(date) { return 'food/' + monthOf(date) + '/legacy-' + date + '.json'; }

  function isoNow(d) { return (d instanceof Date ? d : new Date()).toISOString(); }

  function foodRecord(input, prev) {
    const id = (prev && prev.id) || input.id;
    const path = (prev && prev.path) || input.path || foodPath(id, (prev && prev.createdDate) || input.date);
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
    const path = (prev && prev.path) || input.path || alcoholPath(id, (prev && prev.date) || input.date);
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

  function movementId(date, dy) {
    const g = dy && dy.garmin;
    const gid = g && (g.activityId != null ? g.activityId : g.id);
    if (gid != null && gid !== '') return 'garmin-' + String(gid);
    return 'garmin-' + date;
  }

  function movementPath(id, date) {
    return 'movement/' + monthOf(date) + '/' + id + '.json';
  }

  function movementFingerprint(date, dy) {
    const c = (dy && dy.cardio) || {};
    const iv = (dy && dy.interval) || {};
    const g = (dy && dy.garmin) || {};
    return JSON.stringify({
      date,
      type: (dy && dy.type) || null,
      durationMin: (dy && dy.durationMin) ?? null,
      walkMin: c.walkMin ?? null,
      km: g.km ?? c.km ?? null,
      hr: c.hr ?? iv.hr ?? g.hr ?? null,
      hrMax: c.hrMax ?? iv.hrMax ?? g.hrMax ?? null,
      durationSec: g.durationSec ?? null,
      activityId: g.activityId ?? g.id ?? null,
      activityIds: g.activityIds || null,
      kcal: g.kcal ?? null,
      steps: g.steps ?? null,
      interval: dy && dy.interval ? dy.interval : null,
      cardio: dy && dy.cardio ? dy.cardio : null,
      free: dy && dy.free ? dy.free : null,
      extras: dy && dy.extras ? dy.extras : null,
      note: (dy && dy.note) || null,
      coach: (dy && dy.coach) || null,
      back: dy && dy.back != null ? dy.back : null,
      soreness: dy && dy.soreness != null ? dy.soreness : null,
      weight: dy && dy.weight != null ? dy.weight : null,
      garmin: dy && dy.garmin ? dy.garmin : null
    });
  }

  function movementRecord(date, dy, updatedAt, prev) {
    const c = (dy && dy.cardio) || {};
    const iv = (dy && dy.interval) || {};
    const g = (dy && dy.garmin) || {};
    const id = (prev && prev.id) || movementId(date, dy);
    const path = (prev && prev.path) || movementPath(id, date);
    let durationMin = dy && dy.durationMin != null ? dy.durationMin : null;
    if (durationMin == null) durationMin = c.walkMin ?? null;
    if (durationMin == null && g.durationSec != null) durationMin = Math.round(Number(g.durationSec) / 60);
    if (durationMin == null && iv.min != null) durationMin = iv.min;
    const rec = {
      kind: 'sportify-movement',
      id,
      path,
      date,
      updatedAt,
      type: (dy && dy.type) || 'cardio',
      durationMin,
      distance: g.km ?? c.km ?? null,
      hr: c.hr ?? iv.hr ?? g.hr ?? null,
      hrMax: c.hrMax ?? iv.hrMax ?? g.hrMax ?? null,
      garminActivityId: g.activityId ?? g.id ?? null,
      garminActivityIds: g.activityIds || null,
      kcal: g.kcal ?? null,
      steps: g.steps ?? null,
      deleted: false,
      note: (dy && dy.note) || null,
      coach: (dy && dy.coach) || null
    };
    if (dy && dy.interval) rec.interval = dy.interval;
    if (dy && dy.cardio) rec.cardio = dy.cardio;
    if (dy && dy.free) rec.free = dy.free;
    if (dy && dy.extras) rec.extras = dy.extras;
    if (dy && dy.garmin) rec.garmin = dy.garmin;
    if (dy && dy.back != null) rec.back = dy.back;
    if (dy && dy.soreness != null) rec.soreness = dy.soreness;
    if (dy && dy.weight != null) rec.weight = dy.weight;
    if (iv.reconstructed || (dy && dy.reconstructed)) rec.reconstructed = true;
    return rec;
  }

  function isSeedDay(dy) {
    return !!(dy && (dy.seed === true || dy.seed === 1));
  }

  function historyId(date) { return 'history-' + date; }
  function historyPath(date) { return 'history/' + date + '.json'; }

  function historyInformative(dy) {
    if (!dy || typeof dy !== 'object') return false;
    if (hasDoneSets(dy)) return true;
    if (dy.cardio && (dy.cardio.done || dy.cardio.walkMin != null || dy.cardio.hr != null)) return true;
    if (dy.interval && (dy.interval.done || (Array.isArray(dy.interval.rounds) && dy.interval.rounds.length) || dy.interval.hr != null)) return true;
    if (dy.free && Object.values(dy.free).some(p => p && (p.done || p.min || p.note))) return true;
    if (dy.extras && dy.extras.length) return true;
    if (dy.note || dy.coach || dy.back != null || dy.soreness != null || dy.weight != null) return true;
    return false;
  }

  function shouldUploadHistoryDay(date, dy) {
    return DATE_RE.test(date) && isSeedDay(dy) && historyInformative(dy);
  }

  function historySets(arr) {
    return (arr || []).filter(s => s && (s.done || s.w != null || s.r != null)).map(s => ({
      weight: s.w ?? s.weight ?? null,
      reps: s.r ?? s.reps ?? null,
      rir: s.rir ?? null,
      done: !!s.done
    }));
  }

  function historyRecord(date, dy, updatedAt, prev, nameOf) {
    const id = (prev && prev.id) || historyId(date);
    const path = (prev && prev.path) || historyPath(date);
    const exercises = [];
    for (const [ex, arr] of Object.entries((dy && dy.sets) || {})) {
      const sets = historySets(arr);
      if (!sets.length) continue;
      exercises.push({ id: ex, name: nameOf ? nameOf(ex) : ex, sets });
    }
    const rec = {
      kind: 'sportify-history',
      id,
      path,
      date,
      updatedAt,
      type: (dy && dy.type) || null,
      deleted: false,
      exercises,
      note: (dy && dy.note) || null,
      coach: (dy && dy.coach) || null
    };
    if (dy && dy.cardio) rec.cardio = dy.cardio;
    if (dy && dy.interval) rec.interval = dy.interval;
    if (dy && dy.free) rec.free = dy.free;
    if (dy && dy.extras) rec.extras = dy.extras;
    if (dy && dy.back != null) rec.back = dy.back;
    if (dy && dy.soreness != null) rec.soreness = dy.soreness;
    if (dy && dy.weight != null) rec.weight = dy.weight;
    if (dy && dy.durationMin != null) rec.durationMin = dy.durationMin;
    if (dy && dy.garmin) rec.garmin = dy.garmin;
    return rec;
  }

  function historyFingerprint(date, dy) {
    return JSON.stringify(historyRecord(date, dy, '', null));
  }

  function shouldUploadMovementDay(date, dy) {
    if (!DATE_RE.test(date) || !dy || dy.seed) return false;
    return isInjectedDay(dy);
  }

  function publicPayload(rec, appVer) {
    const out = { ...rec };
    delete out.path;
    delete out.uploaded;
    delete out.createdDate;
    out.app = 'sportify';
    out.version = appVer || null;
    return out;
  }

  function markDeleted(rec, updatedAt) {
    return { ...rec, deleted: true, updatedAt, uploaded: false };
  }

  function ensureLogState(S) {
    if (!S || typeof S !== 'object') return S;
    if (!Array.isArray(S.food)) S.food = [];
    if (!Array.isArray(S.alcohol)) S.alcohol = [];
    if (!S.nutrition || typeof S.nutrition !== 'object') S.nutrition = {};
    if (!S.logMeta || typeof S.logMeta !== 'object') S.logMeta = { legacy: {} };
    if (!S.logMeta.legacy || typeof S.logMeta.legacy !== 'object') S.logMeta.legacy = {};
    if (!S.logMeta.movement || typeof S.logMeta.movement !== 'object') S.logMeta.movement = {};
    if (!S.logMeta.history || typeof S.logMeta.history !== 'object') S.logMeta.history = {};
    for (const rec of S.food) {
      if (!rec || !rec.id) continue;
      if (!rec.path) rec.path = rec.legacy ? legacyPath(rec.date) : foodPath(rec.id, rec.date);
    }
    for (const rec of S.alcohol) {
      if (!rec || !rec.id) continue;
      if (!rec.path) rec.path = alcoholPath(rec.id, rec.date);
    }
    return S;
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

  function isInjectedDay(dy) {
    if (!dy || typeof dy !== 'object') return false;
    if (dy.garmin && typeof dy.garmin === 'object') return true;
    if (dy.coach) return true;
    if (dy.note && GARMIN_NOTE.test(String(dy.note))) return true;
    if (dy.reconstructed || dy.imported || dy.fromGarmin || dy.injected) return true;
    if (dy.src && /garmin|import|reconstruct/i.test(String(dy.src))) return true;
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

  function shouldBackfillTrainingDay(date, dy, remoteDates, opts) {
    opts = opts || {};
    if (!DATE_RE.test(date) || !dy) return false;
    if (dy.seed) return false;
    if (opts.seedDate && date <= opts.seedDate && !dy.saved && !hasUserTimedSets(dy)) return false;
    if (remoteDates && remoteDates.has(date)) return false;
    if (dy.sentAt) return false;
    if (opts.outboxDates && opts.outboxDates.has(date)) return false;
    if (opts.queuedDates && opts.queuedDates.has(date)) return false;
    if (!hasLoggedWorkout(dy)) return false;
    if (opts.today && date > opts.today) return !!dy.saved;
    if (opts.today && date === opts.today && !dy.saved) return false;
    if (isInjectedDay(dy) && !dy.saved && !hasUserTimedSets(dy)) return false;
    if (dy.saved || hasUserTimedSets(dy)) return true;
    if ((dy.cardio && dy.cardio.done) || (dy.interval && dy.interval.done) || (dy.free && Object.values(dy.free).some(p => p && (p.done || p.min)))) return true;
    return false;
  }

  function deferredBackfillDates(days, opts) {
    opts = opts || {};
    const out = [];
    if (!opts.today || !days) return out;
    for (const date of Object.keys(days)) {
      const dy = days[date];
      if (!DATE_RE.test(date) || date < opts.today || !dy || dy.seed || dy.sentAt || dy.saved) continue;
      if (!hasLoggedWorkout(dy)) continue;
      if (isInjectedDay(dy) && !hasUserTimedSets(dy)) continue;
      out.push(date);
    }
    return out;
  }

  function queueKey(kind, id) { return kind + ':' + id; }

  function itemStamp(item) {
    if (!item) return '';
    return String(item.updatedAt || '') + '|' + String(item.path || '') + '|' + JSON.stringify(item.payload || null);
  }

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

  function dequeueIfSame(storage, key, item) {
    const q = readQueue(storage, key);
    const k = queueKey(item.kind, item.id);
    if (q[k] && itemStamp(q[k]) === itemStamp(item)) {
      delete q[k];
      writeQueue(storage, key, q);
      return true;
    }
    return false;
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

    async function exists(path) {
      const r = await request(path, { method: 'GET' }, '?ref=main');
      if (r.status === 404) return false;
      if (!r.ok) { const e = new Error('GitHub GET ' + r.status); e.status = r.status; throw e; }
      return true;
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
      for (let attempt = 0; attempt < 3; attempt++) {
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
        if (r.status === 409 || r.status === 422) {
          if (putOpts.createOnly) {
            if (await exists(path)) return { skipped: true, reason: 'exists' };
            if (attempt < 2) continue;
          } else if (attempt < 2) {
            continue;
          }
        }
        const e = new Error('GitHub PUT ' + r.status); e.status = r.status; throw e;
      }
      const e = new Error('GitHub PUT fehlgeschlagen'); e.status = 0; throw e;
    }

    return { url, getJson, list, put, exists, uPath: p => uPath(getUid(), p) };
  }

  async function flushQueue(opts) {
    const storage = opts.storage;
    const key = opts.key;
    const github = opts.github;
    let ok = 0, failed = 0, lastError = null;
    const seenFail = new Set();
    for (let round = 0; round < 12; round++) {
      const q = readQueue(storage, key);
      const ids = Object.keys(q);
      if (!ids.length) break;
      let progressed = false;
      for (const k of ids) {
        const item = readQueue(storage, key)[k];
        if (!item) continue;
        const stamp = itemStamp(item);
        if (seenFail.has(k + '|' + stamp)) continue;
        try {
          await github.put(item.path, item.payload, item.message || ('Sportify ' + item.kind + ' ' + item.id), { createOnly: !!item.createOnly });
          const removed = dequeueIfSame(storage, key, item);
          ok++;
          progressed = true;
          if (removed && opts.onSuccess) opts.onSuccess(item);
        } catch (e) {
          failed++;
          lastError = e;
          seenFail.add(k + '|' + stamp);
          if (e && (e.net || e.status === 0)) {
            return { ok, failed, lastError, pending: Object.keys(readQueue(storage, key)).length };
          }
        }
      }
      if (!progressed) break;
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
    DATE_RE, TIME_RE, uPath, newId, monthOf, foodPath, alcoholPath, legacyId, legacyPath, isoNow,
    foodRecord, alcoholRecord, legacyRecord, publicPayload, markDeleted, ensureLogState,
    movementId, movementPath, movementFingerprint, movementRecord, shouldUploadMovementDay,
    isSeedDay, historyId, historyPath, historyInformative, shouldUploadHistoryDay, historyRecord, historyFingerprint,
    hasLoggedWorkout, hasDoneSets, hasUserTimedSets, isInjectedDay, remoteSessionDates,
    shouldBackfillTrainingDay, deferredBackfillDates,
    queueKey, itemStamp, readQueue, writeQueue, enqueue, dequeue, dequeueIfSame, createGithub, flushQueue,
    validateFoodInput, validateAlcoholInput
  };
});

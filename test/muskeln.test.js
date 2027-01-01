const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../muskeln.js');

const KATALOG = {
  bench: { m: ['Brust'], m2: ['Trizeps', 'Schultern'] }, row: { m: ['Oberer Rücken', 'Lat'], m2: ['Bizeps'] },
  pallof: { m: ['Rumpf'], m2: ['Seitliche Bauchmuskeln'] }, walk: { m: ['Cardio'] }
};
const satz = (n) => Array.from({ length: n }, () => ({ w: 20, r: 8, done: true }));
const von = (l, key) => l.gruppen.find((g) => g.key === key);

test('Hauptmuskel zählt ganz, Helfer halb, derselbe Muskel nur einmal', () => {
  assert.deepEqual(M.getroffen(KATALOG.bench), { trizeps: 0.5, schulter: 0.5, brust: 1 });
  assert.deepEqual(M.getroffen(KATALOG.pallof), { bauch: 1 });
  assert.deepEqual(M.getroffen(KATALOG.walk), {});
  assert.deepEqual(M.getroffen(undefined), {});
});

test('nur abgehakte Sätze der letzten 7 Tage, nichts aus der Zukunft', () => {
  const l = M.lage({
    '2026-12-31': { sets: { bench: [...satz(3), { w: 20, r: 8, done: false }, null] } },
    '2026-12-26': { sets: { bench: satz(2) } },
    '2026-12-25': { sets: { bench: satz(5) } },
    '2027-01-02': { sets: { bench: satz(5) } }
  }, KATALOG, '2027-01-01');
  assert.equal(von(l, 'brust').saetze, 5);
  assert.equal(von(l, 'trizeps').saetze, 2.5);
  assert.deepEqual([von(l, 'brust').stufe, von(l, 'trizeps').stufe, von(l, 'po').stufe], [2, 1, 0]);
  assert.equal(von(l, 'brust').her, 1);
});

test('Rückstand: nicht frisch Trainiertes, aus verschiedenen Ecken, nichts mit erreichtem Ziel', () => {
  const l = M.lage({ '2026-12-31': { sets: { row: satz(2) } }, '2026-12-28': { sets: { bench: satz(10) } } }, KATALOG, '2027-01-01');
  const keys = l.fokus.map((g) => g.key);
  assert.equal(keys.length, 3);
  for (const k of ['ruecken', 'lat', 'bizeps', 'brust']) assert.ok(!keys.includes(k), k);
  assert.deepEqual([...keys].sort(), ['bauch', 'po', 'schulter_h']);
});

test('ohne Sätze keine Daten', () => {
  for (const tage of [{}, null, { '2027-01-01': { cardio: { done: true } } }]) assert.equal(M.lage(tage, KATALOG, '2027-01-01').daten, false);
});

test('Katalog der App: jeder Muskelname ist bekannt oder bewusst nicht auf der Karte, Vorschläge gibt es', () => {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const katalog = html.slice(html.indexOf('const EX={'), html.indexOf('function peek('));
  const ohne = new Set(['Cardio', 'Mobilität', 'Schienbein', 'Sprunggelenk', 'Innenschenkel']);
  const namen = [...katalog.matchAll(/[ ,{]m2?:\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/'/g, '')));
  assert.ok(namen.length > 40);
  for (const n of namen) assert.ok(M.NAMEN[n] || ohne.has(n), n);
  for (const [, ex] of Object.values(M.GRUPPEN)) assert.match(katalog, new RegExp(`\\n ${ex}:\\{`), ex);
  assert.match(html, /<script src="muskeln\.js"><\/script>/);
  assert.match(fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8'), /'muskeln\.js'/);
});

// Welche Muskeln in den letzten 7 Tagen wie viele Sätze bekommen haben und welche im Rückstand sind.
// Reine Funktionen ohne Trainingsdaten. Gleiche Regeln wie im Athletic OS (athletic/muskeln.py):
// Hauptmuskel zählt den ganzen Satz, Helfer einen halben. Unbekanntes wird nicht geschätzt.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SportifyMuskeln = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ZIEL = 10, FENSTER = 7, ERHOLT_NACH = 2, FOKUS = 3;
  // key → Name und Übung aus dem Katalog der App (ohne Sprünge und Läufe)
  const GRUPPEN = {
    brust: ['Brust', 'benchdb'], schulter: ['Schultern', 'shoulderdb'], schulter_h: ['Hintere Schulter', 'facepull'],
    trizeps: ['Trizeps', 'pushdown'], bizeps: ['Bizeps', 'curl'], ruecken: ['Oberer Rücken', 'row'], lat: ['Lat', 'latpull'],
    bauch: ['Bauch', 'plankpt'], po: ['Po', 'hipthrust'], quadrizeps: ['Oberschenkel vorn', 'legpress'],
    beinbeuger: ['Oberschenkel hinten', 'legcurl'], waden: ['Waden', 'calf']
  };
  // Bezeichnungen im Übungskatalog → key. Was hier fehlt (Cardio, Mobilität …), steht nicht auf der Karte.
  const NAMEN = {
    'Brust': 'brust', 'Obere Brust': 'brust', 'Schultern': 'schulter', 'Hintere Schulter': 'schulter_h', 'Trizeps': 'trizeps',
    'Bizeps': 'bizeps', 'Oberer Rücken': 'ruecken', 'Rücken': 'ruecken', 'Lat': 'lat', 'Bauch': 'bauch', 'Rumpf': 'bauch',
    'Seitliche Bauchmuskeln': 'bauch', 'Po': 'po', 'Quadrizeps': 'quadrizeps', 'Oberschenkel vorn': 'quadrizeps',
    'Beinbeuger': 'beinbeuger', 'Beinrückseite': 'beinbeuger', 'Waden': 'waden'
  };
  // Je Ecke zuerst der am meisten vernachlässigte Muskel, sonst käme dreimal Oberkörper.
  const ECKEN = [['brust', 'schulter', 'trizeps'], ['ruecken', 'lat', 'schulter_h', 'bizeps'], ['po', 'quadrizeps', 'beinbeuger', 'waden'], ['bauch']];
  const tagNr = (d) => { const [y, m, t] = d.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, t) / 864e5); };

  // Übung aus dem Katalog → { key: Anteil am Satz }
  function getroffen(uebung) {
    const aus = {};
    for (const n of (uebung && uebung.m2) || []) if (NAMEN[n]) aus[NAMEN[n]] = 0.5;
    for (const n of (uebung && uebung.m) || []) if (NAMEN[n]) aus[NAMEN[n]] = 1;
    return aus;
  }

  function lage(tage, katalog, heute) {
    const h = tagNr(heute), woche = {}, zuletzt = {};
    let daten = false;
    for (const [d, tag] of Object.entries(tage || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !tag || !tag.sets) continue;
      const her = h - tagNr(d);
      if (her < 0) continue;
      for (const [ex, saetze] of Object.entries(tag.sets)) {
        const n = Array.isArray(saetze) ? saetze.filter((s) => s && s.done).length : 0;
        if (!n) continue;
        for (const [key, anteil] of Object.entries(getroffen(katalog[ex]))) {
          daten = true;
          zuletzt[key] = Math.min(zuletzt[key] ?? Infinity, her);
          if (her < FENSTER) woche[key] = (woche[key] || 0) + anteil * n;
        }
      }
    }
    const gruppen = Object.entries(GRUPPEN).map(([key, [name, ex]]) => {
      const saetze = woche[key] || 0, her = zuletzt[key] ?? null;
      return { key, name, ex, saetze, her, bereit: her === null || her >= ERHOLT_NACH,
        stufe: !saetze ? 0 : saetze >= ZIEL ? 3 : saetze >= ZIEL / 2 ? 2 : 1 };
    });
    const offen = gruppen.filter((g) => g.bereit && g.saetze < ZIEL)
      .sort((a, b) => a.saetze - b.saetze || (b.her ?? 999) - (a.her ?? 999));
    const erste = [];
    for (const g of offen) {
      const ecke = ECKEN.find((e) => e.includes(g.key));
      if (!erste.some((x) => ecke.includes(x.key))) erste.push(g);
    }
    const fokus = [...erste, ...offen.filter((g) => !erste.includes(g))].slice(0, FOKUS);
    return { gruppen, fokus, ziel: ZIEL, daten };
  }

  return { GRUPPEN, NAMEN, ZIEL, getroffen, lage };
});

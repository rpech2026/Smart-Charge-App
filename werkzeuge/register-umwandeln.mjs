// Wandelt die CSV-Datei des Ladesäulenregisters in kleine Dateien für die App um.
// Aufruf: node werkzeuge/register-umwandeln.mjs <Datei.csv> [Zielordner]
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { basename } from 'node:path';
import { entfernung, kachel } from '../logik.js';

export function csvLesen(text) {
  const zeilen = [];
  let zeile = [], feld = '', zitat = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (zitat) {
      if (c !== '"') feld += c;
      else if (text[i + 1] === '"') { feld += '"'; i++; }
      else zitat = false;
    } else if (c === '"' && feld === '') zitat = true;
    else if (c === ';') { zeile.push(feld); feld = ''; }
    else if (c === '\n') { zeile.push(feld.replace(/\r$/, '')); zeilen.push(zeile); zeile = []; feld = ''; }
    else feld += c;
  }
  if (feld || zeile.length) { zeile.push(feld); zeilen.push(zeile); }
  return zeilen;
}

export const textAus = puffer => {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(puffer); }
  catch { return new TextDecoder('windows-1252').decode(puffer); }
};

const zahl = t => { const n = parseFloat(String(t ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const sauber = t => String(t ?? '').replace(/\s+/g, ' ').trim();
const kwAus = t => Math.max(0, ...String(t ?? '').split(/[;|\s]+/).map(zahl).filter(n => n > 0 && n <= 2000));

// C = CCS, H = CHAdeMO, 2 = Typ 2, S = Schuko, T = Tesla
export const steckerAus = t => {
  const s = String(t ?? '');
  return (/ccs|combo/i.test(s) ? 'C' : '') + (/chademo/i.test(s) ? 'H' : '') +
    (/typ ?2(?! ?\(?(ccs|combo))/i.test(s.replace(/[^;,|]*combo[^;,|]*/gi, '')) ? '2' : '') +
    (/schuko/i.test(s) ? 'S' : '') + (/tesla/i.test(s) ? 'T' : '');
};
const istDc = (t, kw) => /ccs|combo|chademo|\bDC\b/i.test(t) || (/tesla/i.test(t) && kw > 43);

export function umwandeln(text) {
  const zeilen = csvLesen(text);
  const k = zeilen.findIndex(z => z.some(f => sauber(f) === 'Betreiber') && z.some(f => sauber(f) === 'Breitengrad'));
  if (k < 0) throw new Error('Kopfzeile nicht gefunden. Hat sich das Format des Registers geändert?');
  const kopf = zeilen[k].map(sauber);
  const spalte = muster => kopf.findIndex(n => muster.test(n));
  const S = {
    betreiber: spalte(/^Betreiber$/), name: spalte(/^Anzeigename/), status: spalte(/^Status$/),
    kw: spalte(/^(Nennleistung Ladeeinrichtung|Installierte Leistung)/), anzahl: spalte(/^Anzahl Ladepunkte/), art: spalte(/^Art der Ladeeinrichtung/),
    strasse: spalte(/^Straße$/), nr: spalte(/^Hausnummer$/), plz: spalte(/^Postleitzahl$/), ort: spalte(/^Ort$/),
    lat: spalte(/^Breitengrad$/), lon: spalte(/^Längengrad$/), zeiten: spalte(/^Öffnungszeiten$/),
    tage: spalte(/^Öffnungszeiten: ?Wochentage/), uhr: spalte(/^Öffnungszeiten: ?Tageszeiten/),
  };
  for (const n of ['betreiber', 'strasse', 'plz', 'ort', 'lat', 'lon', 'kw'])
    if (S[n] < 0) throw new Error('Spalte fehlt: ' + n);
  const punkte = [1, 2, 3, 4, 5, 6].map(i => ({
    st: spalte(new RegExp('^Steckertypen ?' + i + '$')), kw: spalte(new RegExp('^(Nennleistung Stecker|P) ?' + i + '( |$)')),
    id: spalte(new RegExp('^EVSE-ID ?' + i + '$')) })).filter(p => p.st >= 0);
  if (!punkte.length) throw new Error('Spalten mit Steckertypen fehlen');

  const gruppen = new Map(), zaehler = { zeilen: 0, ohneOrt: 0, ausserBetrieb: 0, ohneLeistung: 0 };
  for (const z of zeilen.slice(k + 1)) {
    if (z.length < kopf.length / 2) continue;
    zaehler.zeilen++;
    const lat = zahl(z[S.lat]), lon = zahl(z[S.lon]);
    if (!(lat > 47 && lat < 55.2 && lon > 5.5 && lon < 15.2)) { zaehler.ohneOrt++; continue; }
    if (S.status >= 0 && sauber(z[S.status]) && !/^in betrieb$/i.test(sauber(z[S.status]))) { zaehler.ausserBetrieb++; continue; }
    const g = { kw: 0, kwAc: 0, kwDc: 0, ac: 0, dc: 0, stecker: '', evse: [] };
    const gesamt = kwAus(z[S.kw]);
    for (const p of punkte) {
      const t = sauber(z[p.st]);
      // Reine Lkw-Anschlüsse (MCS) passen an kein Auto.
      if (!t || /^DC Megawatt[^;]*$/.test(t)) continue;
      const kw = Math.min(...[kwAus(z[p.kw]), gesamt].filter(Boolean)) ;
      if (istDc(t, kw)) { g.dc++; g.kwDc = Math.max(g.kwDc, Number.isFinite(kw) ? kw : 0); }
      else { g.ac++; g.kwAc = Math.max(g.kwAc, Number.isFinite(kw) ? kw : 0); }
      g.stecker += steckerAus(t);
      for (const e of sauber(z[p.id]).split(/[;, ]+/)) if (e.length > 5) g.evse.push(e.replaceAll('*', '').toUpperCase());
    }
    if (!g.ac && !g.dc && punkte.some(p => sauber(z[p.st]))) continue;
    if (!g.ac && !g.dc) {
      const n = zahl(z[S.anzahl]) || 1;
      if (/schnell/i.test(z[S.art])) { g.dc = n; g.kwDc = gesamt; } else { g.ac = n; g.kwAc = gesamt; }
    }
    if (!(g.kwAc || g.kwDc)) { zaehler.ohneLeistung++; continue; }
    const betreiber = sauber(z[S.betreiber]), plz = sauber(z[S.plz]).padStart(5, '0'), ort = sauber(z[S.ort]);
    const strasse = sauber(sauber(z[S.strasse]) + ' ' + sauber(z[S.nr]).replace(/^(\W+|0+)$/, ''));
    const offen = sauber(z[S.zeiten]);
    const zeiten = /24|rund um/i.test(offen) ? '24' : /keine angabe/i.test(offen) || !offen ? ''
      : sauber([z[S.tage], z[S.uhr]].filter(Boolean).join(' ')).slice(0, 160) || offen;
    // Säulen desselben Betreibers sind eine Station, wenn sie dieselbe Adresse haben und nah
    // beieinander stehen, oder wenn sie praktisch am selben Punkt stehen (Adressen sind oft uneinheitlich).
    const adresse = [plz, strasse].join('|').toLowerCase(), liste = [], bk = betreiber.toLowerCase();
    const y = Math.floor(lat * 100), x = Math.floor(lon * 100);
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) liste.push(...(gruppen.get([bk, y + i, x + j].join('|')) ?? []));
    const da = liste.find(o => o.adresse === adresse && entfernung(o, { lat, lon }) < 0.2) ?? liste.find(o => entfernung(o, { lat, lon }) < 0.04);
    if (da) {
      da.ac += g.ac; da.dc += g.dc; da.kwAc = Math.max(da.kwAc, g.kwAc); da.kwDc = Math.max(da.kwDc, g.kwDc);
      da.stecker += g.stecker; da.evse.push(...g.evse); da.zeiten ||= zeiten;
      if (!/\d/.test(da.strasse) && /\d/.test(strasse)) da.strasse = strasse;
    } else {
      const f = [bk, y, x].join('|');
      if (!gruppen.has(f)) gruppen.set(f, []);
      gruppen.get(f).push({ ...g, adresse, betreiber, name: sauber(z[S.name]), strasse, plz, ort, lat, lon, zeiten });
    }
  }

  const kacheln = {}, ionity = [], orte = new Map(), ids = new Set();
  let anzahl = 0, ladepunkte = 0;
  for (const s of [...gruppen.values()].flat()) {
    const lat = +s.lat.toFixed(5), lon = +s.lon.toFixed(5);
    // Kennung aus Lage und Betreiber, damit Gemerktes ein Datenupdate übersteht.
    let id = lat.toFixed(4) + ',' + lon.toFixed(4) + ',' + s.betreiber.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    while (ids.has(id)) id += '+';
    ids.add(id);
    const name = s.name && s.name.toLowerCase() !== s.betreiber.toLowerCase() ? s.name : '';
    const z = [id, s.betreiber, name, s.strasse, s.plz, s.ort, lat, lon, s.dc ? s.kwDc : s.kwAc, s.ac, s.dc,
      [...'C2HST'].filter(c => s.stecker.includes(c)).join(''), s.zeiten, [...new Set(s.evse)]];
    (kacheln[kachel(lat, lon)] ??= []).push(z);
    if (/ionity/i.test(s.betreiber)) ionity.push(z);
    anzahl++; ladepunkte += s.ac + s.dc;
    const o = orte.get(s.plz + s.ort) ?? orte.set(s.plz + s.ort, [s.ort, s.plz, 0, 0, 0]).get(s.plz + s.ort);
    o[2] += lat; o[3] += lon; o[4]++;
  }
  const orteListe = [...orte.values()].map(([n, p, a, b, c]) => [n, p, +(a / c).toFixed(4), +(b / c).toFixed(4), c]).sort((a, b) => b[4] - a[4]);
  return { kacheln, ionity, orte: orteListe, zaehler, anzahl, ladepunkte };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const [, , datei, ziel = new URL('../daten', import.meta.url).pathname] = process.argv;
  if (!datei) { console.error('Aufruf: node werkzeuge/register-umwandeln.mjs <Datei.csv> [Zielordner]'); process.exit(1); }
  const stand = basename(datei).match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (!stand) { console.error('Im Dateinamen fehlt das Datum (JJJJ-MM-TT).'); process.exit(1); }
  const e = umwandeln(textAus(readFileSync(datei)));
  if (e.anzahl < 100 && !process.argv.includes('--klein')) throw new Error('Nur ' + e.anzahl + ' Stationen gefunden, das kann nicht stimmen.');
  rmSync(ziel, { recursive: true, force: true });
  mkdirSync(ziel, { recursive: true });
  const schreiben = (n, d) => writeFileSync(ziel + '/' + n + '.json', '[' + d.map(z => JSON.stringify(z)).join(',\n') + ']\n');
  for (const [k, d] of Object.entries(e.kacheln)) schreiben(k, d);
  schreiben('ionity', e.ionity); schreiben('orte', e.orte);
  writeFileSync(ziel + '/info.json', JSON.stringify({ stand, stationen: e.anzahl, ladepunkte: e.ladepunkte, kacheln: Object.keys(e.kacheln) }) + '\n');
  console.log({ stand, ...e.zaehler, stationen: e.anzahl, ladepunkte: e.ladepunkte, ionity: e.ionity.length, orte: e.orte.length, kacheln: Object.keys(e.kacheln).length });
}

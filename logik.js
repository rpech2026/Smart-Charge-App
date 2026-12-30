// Reine Rechenlogik ohne Anzeige, damit sie sich testen lässt.

// Vertrag und Pakete bei smart charge@street (Stand Dezember 2026).
// gebuehr = Ladevorgangsgebühr. null heißt: nicht bekannt.
export const VERTRAG = {
  ohne: { name: 'Ohne Vertrag', monat: 0, gebuehr: 0 },
  peak: { name: 'Peak', monat: 0, gebuehr: 0.44 },
  go: { name: 'Go', monat: 4.95, gebuehr: null },
};
export const PAKET = {
  kein: { name: 'Kein Paket', monat: 0, rabatt: 0 },
  flex: { name: 'IONITY Flex', monat: 6.99, rabatt: 0.25 },
  max: { name: 'IONITY Max', monat: 11.99, rabatt: 0.35 },
};
// IONITY: 6,60 € je Stunde ab Minute 60, nur zwischen 6 und 22 Uhr.
export const BLOCK = { abMinute: 60, jeMinute: 0.11 };

const rund = n => Math.round(n * 1000) / 1000;
export const hatPaket = e => e.vertrag !== 'ohne' && e.paket !== 'kein';
export const tarifName = e =>
  VERTRAG[e.vertrag].name + (hatPaket(e) ? ' mit ' + PAKET[e.paket].name : '');

// e.ionityBasis ist der Vertragspreis ohne Paket. Der Paketrabatt geht davon ab.
export const ionityPreis = e =>
  rund(e.ionityBasis - (hatPaket(e) ? PAKET[e.paket].rabatt : 0));
export const ionityBasisAus = (preis, e) =>
  rund(preis + (hatPaket(e) ? PAKET[e.paket].rabatt : 0));

// "0,37" oder "0.37" -> 0.37. Alles Unplausible -> null.
export function preisLesen(text) {
  const t = String(text).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0.05 && n <= 2 ? n : null;
}

// Preis je kWh für eine Station oder null, wenn er nicht bekannt ist.
// Selbst eingetragene Preise gelten nur für den Vertrag, mit dem sie eingetragen wurden.
export function preis(s, e, eigene = {}, live = null) {
  const eigen = eigene[s.id];
  if (eigen && eigen.tarif === e.vertrag + '/' + (s.ionity ? e.paket : ''))
    return { kwh: eigen.kwh, quelle: 'eigen', gebuehr: s.ionity && hatPaket(e) ? 0 : VERTRAG[e.vertrag].gebuehr };
  if (s.ionity && e.vertrag !== 'ohne')
    return { kwh: ionityPreis(e), quelle: 'ionity', gebuehr: hatPaket(e) ? 0 : VERTRAG[e.vertrag].gebuehr };
  if (e.vertrag === 'ohne' && live?.preis > 0)
    return { kwh: live.preis, quelle: 'live', gebuehr: 0 };
  return null;
}
export const eigenerTarif = (s, e) => e.vertrag + '/' + (s.ionity ? e.paket : '');

// Ladezeit in Minuten. Beim Schnellladen sinkt die Leistung, darum Faktor 0,7.
export const ladezeit = (s, e) =>
  (e.kwh / (s.dc ? Math.min(s.kw, e.autoDc) * 0.7 : Math.min(s.kw, e.autoAc))) * 60;

export function kosten(s, e, eigene, live) {
  const p = preis(s, e, eigene, live);
  if (!p) return null;
  const strom = e.kwh * p.kwh;
  const block = s.ionity ? Math.max(0, Math.round(ladezeit(s, e)) - BLOCK.abMinute) * BLOCK.jeMinute : 0;
  return { ...p, strom, block, summe: strom + (p.gebuehr ?? 0) + block };
}

export function entfernung(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// Kacheln von 0,5 Grad. Schlüssel "101_23" steht für 50,5 Nord und 11,5 Ost.
export const kachel = (lat, lon) => Math.floor(lat * 2) + '_' + Math.floor(lon * 2);
export function kachelnIn(sued, west, nord, ost) {
  const k = [];
  for (let y = Math.floor(sued * 2); y <= Math.floor(nord * 2); y++)
    for (let x = Math.floor(west * 2); x <= Math.floor(ost * 2); x++) k.push(y + '_' + x);
  return k;
}
export function kachelnUm(o, km) {
  const dy = km / 111.2, dx = km / (111.2 * Math.cos((o.lat * Math.PI) / 180));
  return kachelnIn(o.lat - dy, o.lon - dx, o.lat + dy, o.lon + dx);
}

// Zeile aus den Datendateien -> Station
export function station(z) {
  const [id, betreiber, name, strasse, plz, ort, lat, lon, kw, ac, dc, stecker, zeiten, evse] = z;
  return { id, betreiber, name, strasse, plz, ort, lat, lon, kw, ac, dc, stecker, zeiten, evse,
    ionity: /ionity/i.test(betreiber) };
}

export function passt(s, f) {
  return (!f.schnell || (s.dc > 0 && s.kw >= 50)) && (!f.ionity || s.ionity);
}

// Suche nach Ort oder Postleitzahl. orte: [Name, PLZ, lat, lon, Anzahl], größte zuerst.
const glatt = t => t.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
export function orteSuchen(orte, text, max = 6) {
  const q = glatt(text);
  if (q.length < 2) return [];
  const [, plz, rest] = q.match(/^(\d*)\s*(.*)$/);
  const treffer = new Map();
  for (const o of orte) {
    const n = glatt(o[0]);
    if (plz && !o[1].startsWith(plz)) continue;
    if (rest && !n.split(' ').some((_, i, w) => w.slice(i).join(' ').startsWith(rest))) continue;
    // Ohne Postleitzahl zählt ein Ort mit mehreren Postleitzahlen einmal je Region.
    const key = plz ? o[1] + n : n + o[1].slice(0, 2), da = treffer.get(key);
    if (!da) { treffer.set(key, [n === rest ? 0 : n.startsWith(rest) ? 1 : 2, [...o]]); continue; }
    const g = da[1], summe = g[4] + o[4];
    g[2] = (g[2] * g[4] + o[2] * o[4]) / summe; g[3] = (g[3] * g[4] + o[3] * o[4]) / summe; g[4] = summe;
  }
  return [...treffer.values()].sort((a, b) => a[0] - b[0] || b[1][4] - a[1][4]).slice(0, max).map(t => t[1]);
}

// Belegung einer Station aus den Live-Daten ihrer Ladepunkte.
export function belegung(s, live) {
  const p = (s.evse ?? []).map(id => live?.punkte?.[id]).filter(Boolean);
  if (!p.length) return null;
  const zahl = z => p.filter(x => x.status === z).length;
  const preise = p.map(x => x.preis).filter(x => x > 0);
  return { frei: zahl('frei'), belegt: zahl('belegt'), defekt: zahl('defekt'), gesamt: p.length,
    preis: preise.length ? Math.max(...preise) : null };
}

import * as Lo from './logik.js';
import { LIVE_URL, liveDaten } from './live.js';

const { VERTRAG, PAKET } = Lo;
const KARTE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const SMART_KARTE = 'https://smart.charge-at-street.com/web/de/smart-de/map';
const $ = i => document.getElementById(i);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const eur = n => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const je = n => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const zahl = n => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const dauer = m => { m = Math.round(m); return m < 60 ? m + ' Min.' : Math.floor(m / 60) + ' Std.' + (m % 60 ? ' ' + (m % 60) + ' Min.' : ''); };
const km = d => d < 1 ? Math.round(d * 100) * 10 + ' m' : (d < 10 ? zahl(d) : Math.round(d)) + ' km';
const datum = t => t.split('-').reverse().join('.');

// ---- Einstellungen, bleiben auf dem Gerät
const lesen = (k, ersatz) => { try { const v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : ersatz; } catch { return ersatz; } };
const merken = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privates Fenster */ } };
const e = { vertrag: 'peak', paket: 'max', ionityBasis: 0.72, kwh: 30, autoAc: 11, autoDc: 150, sort: 'weg', schnell: false, ionity: false, umkreis: 5, ...lesen('lade-einstellungen', {}) };
if (!VERTRAG[e.vertrag] || !PAKET[e.paket]) { e.vertrag = 'peak'; e.paket = 'max'; }
let fav = lesen('lade-gemerkt', []), eigene = lesen('lade-preise', {}), start = lesen('lade-start', null);
if (!Array.isArray(fav)) fav = [];
if (!(start && Number.isFinite(start.lat) && Number.isFinite(start.lon))) start = null;
const sichern = () => merken('lade-einstellungen', e);

let tab = 'laden', offen = null, nurFreie = false, anzahl = 20, live = null, info = null, ergebnis = [], bestesId = null;

// ---- Daten
const alle = new Map(), geladen = new Map();
const holen = async n => { const r = await fetch('daten/' + n + '.json'); if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); };
function kachelLaden(k) {
  if (!geladen.has(k)) geladen.set(k, holen(k).then(z => { for (const x of z) if (!alle.has(x[0])) alle.set(x[0], Lo.station(x)); })
    .catch(f => { geladen.delete(k); throw f; }));
  return geladen.get(k);
}
const kachelnLaden = ks => Promise.all(ks.filter(k => k === 'ionity' || info.kacheln.has(k)).map(kachelLaden));

const bel = s => Lo.belegung(s, live);
const kosten = s => Lo.kosten(s, e, eigene, bel(s));
const weg = s => start ? Lo.entfernung(start, s) : 0;
const titel = s => s.strasse || s.name || s.ort;

// ---- Suche
let lauf = 0;
async function suchen() {
  const n = ++lauf;
  if (!start || !info) return zeigen();
  try {
    await kachelnLaden(e.ionity ? ['ionity'] : Lo.kachelnUm(start, e.umkreis));
  } catch { if (n === lauf) { ergebnis = []; zeigen(); toast('Die Standorte konnten nicht geladen werden. Prüfe deine Internetverbindung.'); } return; }
  if (n !== lauf) return;
  auswerten(); zeigen(); rahmen();
  if (LIVE_URL) {
    const l = await liveDaten(ergebnis.slice(0, 100).flatMap(s => s.evse));
    if (n === lauf && l) { live = l; auswerten(); zeigen(); }
  }
}
function auswerten() {
  const c = new Map(), k = s => { if (!c.has(s)) c.set(s, kosten(s)?.summe ?? Infinity); return c.get(s); }, d = new Map();
  ergebnis = [];
  for (const s of alle.values()) if (Lo.passt(s, e)) { const w = weg(s); if (e.ionity || w <= e.umkreis) { d.set(s, w); ergebnis.push(s); } }
  if (e.ionity) ergebnis = ergebnis.sort((a, b) => d.get(a) - d.get(b)).slice(0, 40);
  if (nurFreie) ergebnis = ergebnis.filter(s => bel(s)?.frei);
  const nah = (a, b) => d.get(a) - d.get(b);
  ergebnis.sort({ weg: nah, preis: (a, b) => (k(a) === k(b) ? 0 : k(a) - k(b)) || nah(a, b), zeit: (a, b) => Lo.ladezeit(a, e) - Lo.ladezeit(b, e) || nah(a, b) }[e.sort]);
}
const bestes = () => {
  const b = ergebnis.find(s => { const x = bel(s); return !x || x.frei; });
  return e.sort === 'preis' && b && !kosten(b) ? null : b;
};

// ---- Anzeige
const stand = s => { const b = bel(s); return !b ? 'Keine Live-Daten' : b.frei ? `<span class="frei">${b.frei} von ${b.gesamt} frei</span>` : `<span class="voll">${b.belegt ? 'Besetzt' : 'Außer Betrieb'}</span>`; };
const zeile = s => { const c = kosten(s); return `<li><button class="st" data-s="${esc(s.id)}"><b>${esc(titel(s))}${s.ionity ? ' <i>IONITY</i>' : ''}</b>${c ? `<span class="p">${eur(c.summe)}</span>` : '<span class="p un">Preis unbekannt</span>'}<small>${start ? km(weg(s)) + ', ' : ''}${s.ionity ? esc(s.ort) : esc(s.betreiber)}</small><small class="r">${zahl(s.kw)} kW, ${dauer(Lo.ladezeit(s, e))}</small></button></li>`; };

function hero() {
  const h = $('hero'), b = bestes();
  bestesId = null;
  if (!start) { h.innerHTML = '<div class="hero"><h2>Wo willst du laden?</h2><p>Gib oben einen Ort ein oder tippe auf „Mein Standort“.</p></div>'; return; }
  if (!ergebnis.length) { h.innerHTML = '<div class="hero"><h2>Hier passt keine Ladesäule</h2><p>Vergrößere den Umkreis oder schalte einen Filter aus.</p></div>'; return; }
  if (!b) { h.innerHTML = '<div class="hero"><h2>Hier ist kein Preis bekannt</h2><p>Trag Preise bei den Stationen selbst ein, oder vergrößere den Umkreis, um IONITY zu finden.</p></div>'; return; }
  bestesId = b.id;
  const c = kosten(b), t = { weg: 'Nächste Ladesäule', preis: 'Günstigste mit bekanntem Preis', zeit: 'Schnellste Ladesäule' }[e.sort];
  const ohne = ergebnis.filter(s => !kosten(s)).length;
  h.innerHTML = `<div class="hero"><h2>${t}</h2><p>${esc(titel(b))}, ${km(weg(b))} entfernt</p><div class="row"><span class="big">${c && e.sort !== 'zeit' ? eur(c.summe) : e.sort === 'zeit' ? 'ca. ' + dauer(Lo.ladezeit(b, e)) : zahl(b.kw) + ' kW'}</span><button class="btn" data-s="${esc(b.id)}">Ansehen</button></div><p>${e.sort === 'preis' && ohne ? `Bei ${ohne} weiteren ist der Preis unbekannt. Sie können günstiger sein.` : (c ? '' : 'Preis unbekannt. ') + (bel(b) ? '' : 'Ob sie frei ist, zeigt die App noch nicht.')}</p></div>`;
}

const STECKER = { C: 'CCS', H: 'CHAdeMO', 2: 'Typ 2', S: 'Schuko', T: 'Tesla' };
function detail() {
  const s = alle.get(offen); if (!s) return;
  const c = kosten(s), b = bel(s), m = Lo.ladezeit(s, e), eigen = c?.quelle === 'eigen', ziel = s.lat + ',' + s.lon;
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
  const nav = apple ? 'https://maps.apple.com/?dirflg=d&daddr=' + ziel : 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + ziel;
  const herkunft = { eigen: 'von dir eingetragen', ionity: 'dein IONITY-Preis' + (Lo.hatPaket(e) ? ' mit ' + PAKET[e.paket].name : ''), live: 'gemeldeter Preis ohne Vertrag' }[c?.quelle];
  $('v-detail').innerHTML = `<button class="plain" id="back">Zurück zur Liste</button><h2>${esc(titel(s))}</h2><p>${esc(s.plz)} ${esc(s.ort)}${start ? ', ' + km(weg(s)) + ' entfernt' : ''}<br>${esc(s.betreiber)}</p>
  <div class="box"><b>${stand(s)}</b>${b ? '' : `<p>Belegung und Preis siehst du auf der <a href="${SMART_KARTE}" target="_blank" rel="noopener">smart-Karte</a>.${s.ionity ? '' : ' Dort steht auch, ob deine Ladekarte hier funktioniert.'}</p>`}</div>
  <div class="acts"><a class="btn" href="${nav}" target="_blank" rel="noopener">Hinfahren</a><button class="btn alt" id="fav" aria-pressed="${fav.some(f => f[0] === s.id)}">${fav.some(f => f[0] === s.id) ? 'Gemerkt' : 'Merken'}</button></div>
  <h3>${e.kwh} kWh laden, ${Lo.tarifName(e)}</h3>
  ${c ? `<dl><div><dt>${e.kwh} kWh zu je ${je(c.kwh)} €<br><small>${herkunft}</small></dt><dd>${eur(c.strom)}</dd></div>${c.gebuehr ? `<div><dt>Ladevorgangsgebühr</dt><dd>${eur(c.gebuehr)}</dd></div>` : c.gebuehr === null ? '<div><dt>Ladevorgangsgebühr</dt><dd>unbekannt, nicht eingerechnet</dd></div>' : ''}${c.block ? `<div><dt>Blockiergebühr nach 60 Minuten (tagsüber)</dt><dd>${eur(c.block)}</dd></div>` : ''}<div class="sum"><dt>Zusammen</dt><dd>${eur(c.summe)}</dd></div></dl>` : '<p>Preis unbekannt.</p>'}
  <div class="f"><label for="eigen">${s.ionity ? 'Hier gilt ein anderer Preis' : 'Preis selbst eintragen'}</label><div class="eu"><input id="eigen" inputmode="decimal" autocomplete="off" value="${eigen ? je(c.kwh) : ''}" aria-describedby="eigenh"><span>€ je kWh</span><button class="btn alt" id="eigenOk">Speichern</button></div><p class="note" id="eigenh">Trag den Preis ein, den die smart-Karte mit deinem Vertrag zeigt. Er wird nur auf diesem Gerät gespeichert.${eigen ? ' Zum Löschen Feld leeren und speichern.' : ''}</p></div>
  ${s.ionity ? '<p class="box">IONITY berechnet zwischen 6 und 22 Uhr nach 60 Minuten 6,60 € je Stunde, auch wenn dein Auto schon voll ist.</p>' : '<p class="note">Manche Betreiber verlangen nach einigen Stunden eine Blockiergebühr. Das Register nennt sie nicht.</p>'}
  <h3>Station</h3><dl><div><dt>Ladezeit ungefähr</dt><dd>${dauer(m)}</dd></div><div><dt>Leistung</dt><dd>bis ${zahl(s.kw)} kW</dd></div>${s.dc ? `<div><dt>Schnellladepunkte</dt><dd>${s.dc}</dd></div>` : ''}${s.ac ? `<div><dt>Normale Ladepunkte</dt><dd>${s.ac}</dd></div>` : ''}<div><dt>Stecker</dt><dd>${[...s.stecker].map(x => STECKER[x]).join(', ') || 'nicht angegeben'}</dd></div><div><dt>Geöffnet</dt><dd>${s.zeiten === '24' ? 'rund um die Uhr' : esc(s.zeiten) || 'nicht angegeben'}</dd></div></dl>`;
}

function tarif() {
  for (const n of ['vertrag', 'paket']) document.querySelectorAll(`[name=${n}]`).forEach(i => { i.checked = i.value === e[n]; });
  $('paket').disabled = $('ionf').hidden = e.vertrag === 'ohne';
  $('ionl').textContent = 'Preis bei IONITY ' + (Lo.hatPaket(e) ? 'mit ' + PAKET[e.paket].name : 'ohne Paket');
  $('ionp').value = je(Lo.ionityPreis(e));
  $('ionh').textContent = 'Voreingestellt sind 0,37 € mit IONITY Max, abgelesen an zwei Stationen im Dezember 2026. Die Preise ohne Paket und mit Flex sind daraus berechnet. Ändere den Preis, wenn die smart-Karte etwas anderes zeigt.';
  const p = PAKET[e.paket], g = VERTRAG[e.vertrag].monat + (Lo.hatPaket(e) ? p.monat : 0);
  $('tsum').innerHTML = `<div class="row"><b>Grundgebühr zusammen</b><b>${eur(g)} im Monat</b></div>${Lo.hatPaket(e) ? `<p>${p.name} rechnet sich gegenüber keinem Paket ab etwa ${Math.ceil(p.monat / p.rabatt)} kWh im Monat bei IONITY.${e.paket === 'max' ? ' Gegenüber Flex rechnet es sich ab 50 kWh.' : ''}</p>` : ''}`;
  $('autoAc').value = e.autoAc; $('autoDc').value = e.autoDc;
}

function zeigen() {
  const ansicht = offen ? 'detail' : tab;
  for (const v of ['laden', 'detail', 'gemerkt', 'tarif']) $('v-' + v).hidden = v !== ansicht;
  document.querySelectorAll('nav button').forEach(b => b.dataset.t === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('sort').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === e.sort));
  $('f-schnell').setAttribute('aria-pressed', e.schnell); $('f-ionity').setAttribute('aria-pressed', e.ionity);
  $('f-frei').hidden = !live; $('f-frei').setAttribute('aria-pressed', nurFreie);
  $('umkreis').value = e.umkreis; $('umkreis').hidden = e.ionity;
  $('kwh').value = e.kwh; $('kwhO').textContent = e.kwh + ' kWh';
  $('tname').textContent = 'Preise mit: ' + Lo.tarifName(e) + ' (ändern)';
  hero();
  $('zahl').textContent = !start || !ergebnis.length ? '' : e.ionity ? `Die ${ergebnis.length} nächsten IONITY-Stationen` : `${zahl(ergebnis.length)} ${ergebnis.length === 1 ? 'Station' : 'Stationen'} im Umkreis von ${e.umkreis} km Luftlinie`;
  $('list').innerHTML = ergebnis.slice(0, anzahl).map(zeile).join('');
  $('mehr').hidden = ergebnis.length <= anzahl;
  if (offen) detail();
  $('favs').innerHTML = fav.map(f => alle.get(f[0]) ? zeile(alle.get(f[0])) : `<li class="note">${esc(f[1])} ist im aktuellen Register nicht mehr zu finden. <button class="plain" data-weg="${esc(f[0])}">Entfernen</button></li>`).join('') || '<li class="note">Noch nichts gemerkt. Öffne eine Station und tippe auf „Merken“.</li>';
  tarif(); pins();
}

// ---- Karte
const karte = L.map('map', { zoomControl: false, minZoom: 5, maxZoom: 19 }).setView([51.2, 10.4], 6);
karte.attributionControl.setPrefix('');
L.control.zoom({ position: 'bottomright', zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(karte);
let bilder = 0, fehler = 0;
L.tileLayer(KARTE, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende' })
  .on('tileload', () => { bilder++; hinweis(); }).on('tileerror', () => { fehler++; hinweis(); }).addTo(karte);
const schicht = L.layerGroup().addTo(karte);
let ich = null, selbst = false;

function hinweis() {
  const t = !bilder && fehler > 3 ? 'Das Kartenbild ist hier nicht erreichbar. Säulen und Liste funktionieren trotzdem.'
    : start && !e.ionity && karte.getZoom() < 10 ? 'Vergrößere die Karte, um alle Säulen zu sehen.' : '';
  $('hinweis').textContent = t; $('hinweis').hidden = !t || !$('ausschnitt').hidden;
}
function pins() {
  schicht.clearLayers();
  hinweis();
  if (ich) ich.remove();
  ich = start ? L.marker(start, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'ich', iconSize: [22, 22] }) }).addTo(karte) : null;
  const z = karte.getZoom(), rand = karte.getBounds().pad(0.1), gruppen = new Map(), fest = new Set([bestesId, offen]);
  const imErgebnis = new Set(ergebnis);
  for (const s of alle.values()) {
    if (!rand.contains(s) || !(z >= 10 || e.ionity ? Lo.passt(s, e) : imErgebnis.has(s)) && s.id !== offen) continue;
    if (fest.has(s.id)) { pin(s); continue; }
    const p = karte.project(s, z), k = z >= 18 ? s.id : Math.floor(p.x / 62) + '_' + Math.floor(p.y / 46);
    gruppen.get(k)?.push(s) ?? gruppen.set(k, [s]);
  }
  for (const g of gruppen.values()) {
    if (g.length === 1) { pin(g[0]); continue; }
    const r = L.latLngBounds(g), d = g.length > 99 ? 46 : 38;
    L.marker([g.reduce((a, s) => a + s.lat, 0) / g.length, g.reduce((a, s) => a + s.lon, 0) / g.length],
      { icon: L.divIcon({ className: 'viele', html: String(g.length), iconSize: [d, d] }), title: g.length + ' Stationen, zum Vergrößern antippen' })
      .on('click', () => { selbst = true; karte.fitBounds(r.pad(0.3), { maxZoom: Math.min(19, Math.max(z + 2, 13)) }); if (karte.getZoom() <= z) karte.setZoom(z + 1); }).addTo(schicht);
  }
}
function pin(s) {
  const c = kosten(s), b = bel(s);
  L.marker(s, { zIndexOffset: s.id === offen ? 2000 : s.id === bestesId ? 1000 : 0, title: titel(s),
    icon: L.divIcon({ className: 'pin ' + (s.dc ? 'dc' : 'ac') + (s.id === bestesId ? ' best' : '') + (s.id === offen ? ' sel' : ''), html: `<span>${b && !b.frei ? '×' : c ? eur(c.summe) : zahl(s.kw) + ' kW'}</span>`, iconSize: [64, 44], iconAnchor: [32, 44] }) })
    .on('click', () => oeffnen(s.id)).addTo(schicht);
}
function rahmen() {
  selbst = true; $('ausschnitt').hidden = true;
  const s = offen ? alle.get(offen) : bestes() ?? ergebnis[0];
  if (s && start && weg(s) < 300) karte.fitBounds(L.latLngBounds([start, s]).pad(0.35), { maxZoom: 15, animate: false });
  else if (s) karte.setView(s, 14, { animate: false });
  else if (start) karte.setView(start, 12, { animate: false });
  selbst = false; pins();
}
karte.on('dragend', () => { if (!offen && tab === 'laden') { $('ausschnitt').hidden = false; hinweis(); } });
karte.on('moveend', async () => {
  if (selbst) selbst = false;
  if (info && karte.getZoom() >= 10 && !e.ionity) {
    const b = karte.getBounds();
    try { await kachelnLaden(Lo.kachelnIn(b.getSouth(), b.getWest(), b.getNorth(), b.getEast())); } catch { /* Liste meldet Ladefehler */ }
  }
  pins();
});

// ---- Bedienung
let uhr;
const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(uhr); uhr = setTimeout(() => { $('toast').hidden = true; }, 5000); };
function oeffnen(id) { offen = id; zeigen(); rahmen(); $('panel').scrollTop = 0; }
function setzeStart(lat, lon, name) {
  start = { lat, lon, name }; merken('lade-start', start);
  $('ort').value = name; $('vorschlag').hidden = true; $('ort').blur();
  tab = 'laden'; offen = null; anzahl = 20; $('panel').scrollTop = 0; suchen();
}
function standort() {
  if (!navigator.geolocation) return toast('Dein Browser gibt keinen Standort weiter. Gib einen Ort ein.');
  $('hier').disabled = true;
  navigator.geolocation.getCurrentPosition(p => { $('hier').disabled = false; setzeStart(p.coords.latitude, p.coords.longitude, 'Mein Standort'); },
    f => { $('hier').disabled = false; toast(f.code === 1 ? 'Der Standort ist nicht freigegeben. Gib oben einen Ort ein.' : 'Dein Standort ließ sich nicht bestimmen. Gib oben einen Ort ein.'); },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}
let orte = null, treffer = [];
async function vorschlagen() {
  const t = $('ort').value;
  try { orte ??= await holen('orte'); } catch { return toast('Die Ortsliste konnte nicht geladen werden.'); }
  if (t !== $('ort').value) return;
  treffer = Lo.orteSuchen(orte, t);
  $('vorschlag').hidden = t.trim().length < 2 || document.activeElement !== $('ort');
  $('vorschlag').innerHTML = treffer.map((o, i) => `<li><button type="button" data-o="${i}">${esc(o[0])} <small>${esc(o[1])}</small></button></li>`).join('') || '<li><p>Kein Ort gefunden. Gesucht wird in Orten mit Ladesäule.</p></li>';
}
$('ort').oninput = vorschlagen;
$('ort').onfocus = () => { $('ort').select(); if (orte) vorschlagen(); };
$('suche').onsubmit = async ev => { ev.preventDefault(); await vorschlagen(); const o = treffer[0]; if (o) setzeStart(o[2], o[3], o[0]); };
$('hier').onclick = standort;

document.addEventListener('click', ev => {
  if (!ev.target.closest('header')) $('vorschlag').hidden = true;
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.o) { const o = treffer[+b.dataset.o]; setzeStart(o[2], o[3], o[0]); }
  else if (b.dataset.s) oeffnen(b.dataset.s);
  else if (b.dataset.t) { tab = b.dataset.t; offen = null; $('toast').hidden = true; if (tab === 'gemerkt') gemerktLaden(); zeigen(); if (tab === 'laden') rahmen(); $('panel').scrollTop = 0; }
  else if (b.dataset.weg) { fav = fav.filter(f => f[0] !== b.dataset.weg); merken('lade-gemerkt', fav); zeigen(); }
  else if (b.id === 'back') { offen = null; zeigen(); rahmen(); }
  else if (b.id === 'fav') { const s = alle.get(offen); fav = fav.some(f => f[0] === offen) ? fav.filter(f => f[0] !== offen) : [...fav, [s.id, titel(s) + ', ' + s.ort, s.lat, s.lon]]; merken('lade-gemerkt', fav); zeigen(); $('fav').focus(); }
  else if (b.id === 'eigenOk') eigenerPreis();
  else if (b.id === 'mehr') { anzahl += 20; zeigen(); }
  else if (b.id === 'ausschnitt') { const c = karte.getCenter(); setzeStart(c.lat, c.lng, 'Kartenmitte'); }
  else if (b.id === 'f-schnell' || b.id === 'f-ionity') { const f = b.id.slice(2); e[f] = !e[f]; anzahl = 20; sichern(); suchen(); }
  else if (b.id === 'f-frei') { nurFreie = !nurFreie; auswerten(); zeigen(); rahmen(); }
  else if (b.closest('#sort')) { e.sort = b.dataset.v; anzahl = 20; sichern(); auswerten(); zeigen(); rahmen(); }
});
function eigenerPreis() {
  const s = alle.get(offen), t = $('eigen').value.trim(), p = Lo.preisLesen(t);
  if (t && p === null) { $('eigenh').textContent = 'Gib einen Preis zwischen 0,05 und 2,00 € ein, zum Beispiel 0,55.'; return; }
  if (t) eigene[s.id] = { kwh: p, tarif: Lo.eigenerTarif(s, e) }; else delete eigene[s.id];
  merken('lade-preise', eigene); auswerten(); zeigen(); toast(t ? 'Preis gespeichert.' : 'Eigener Preis gelöscht.');
}
async function gemerktLaden() {
  try { await kachelnLaden([...new Set(fav.map(f => Lo.kachel(f[2], f[3])))]); if (tab === 'gemerkt') zeigen(); } catch { toast('Gemerkte Stationen konnten nicht geladen werden.'); }
}
$('kwh').oninput = ev => { e.kwh = +ev.target.value; sichern(); auswerten(); zeigen(); };
$('umkreis').onchange = ev => { e.umkreis = +ev.target.value; anzahl = 20; sichern(); suchen(); };
$('v-tarif').onchange = ev => {
  const i = ev.target;
  if (i.id === 'ionp') {
    const v = Lo.preisLesen(i.value);
    if (v === null) { $('ionh').textContent = 'Gib einen Preis zwischen 0,05 und 2,00 € ein, zum Beispiel 0,37.'; return; }
    e.ionityBasis = Lo.ionityBasisAus(v, e);
  } else if (i.id === 'autoAc' || i.id === 'autoDc') e[i.id] = +i.value;
  else e[i.name] = i.value;
  sichern(); auswerten(); zeigen();
};
const wahl = (n, o) => $(n).insertAdjacentHTML('beforeend', o.map(([v, t]) => { const x = (n === 'vertrag' ? VERTRAG : PAKET)[v]; return `<label class="opt"><input type="radio" name="${n}" id="${n}-${v}" value="${v}"><span>${x.name}</span><span>${x.monat ? eur(x.monat) + ' im Monat' : '0 €'}</span><small>${t}</small></label>`; }).join(''));
wahl('vertrag', [['ohne', 'Bezahlen direkt an der Säule'], ['peak', '0,44 € Gebühr je Ladevorgang'], ['go', '5 % günstiger als Peak, außer bei IONITY']]);
wahl('paket', [['kein', 'IONITY zum normalen Vertragspreis'], ['flex', '0,25 € weniger je kWh bei IONITY, keine Ladevorgangsgebühr'], ['max', '0,35 € weniger je kWh bei IONITY, keine Ladevorgangsgebühr']]);
new ResizeObserver(() => karte.invalidateSize()).observe($('stage'));

// ---- Start
zeigen();
try {
  const i = await holen('info');
  info = { ...i, kacheln: new Set(i.kacheln) };
  $('quelle').innerHTML = `Standorte: <a href="https://www.bundesnetzagentur.de/ladesaeulenkarte" target="_blank" rel="noopener">Ladesäulenregister der Bundesnetzagentur</a>, Stand ${esc(datum(i.stand))}, <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>, für diese App zusammengefasst. Neue Säulen können fehlen.`;
  if (start) { $('ort').value = start.name ?? ''; suchen(); }
} catch { toast('Die Standorte konnten nicht geladen werden. Lade die Seite neu.'); }

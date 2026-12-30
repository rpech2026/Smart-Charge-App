import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logik.js';
import { umwandeln, textAus, steckerAus } from '../werkzeuge/register-umwandeln.mjs';

const e = { vertrag: 'peak', paket: 'max', ionityBasis: 0.72, kwh: 30, autoAc: 11, autoDc: 150 };
const ion = { id: 'i', ionity: true, dc: 6, ac: 0, kw: 350 }, ac = { id: 'a', ionity: false, dc: 0, ac: 2, kw: 22 };
const nah = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' statt ' + b);

test('IONITY mit Max: 0,37 € und keine Ladevorgangsgebühr', () => {
  nah(L.kosten(ion, e).summe, 11.10);
  nah(L.kosten(ion, { ...e, paket: 'flex' }).kwh, 0.47);
  nah(L.kosten(ion, { ...e, paket: 'kein' }).summe, 30 * 0.72 + 0.44);
});
test('unbekannte Preise bleiben unbekannt', () => {
  assert.equal(L.kosten(ac, e), null);
  assert.equal(L.kosten(ion, { ...e, vertrag: 'ohne' }), null);
});
test('eigener Preis gilt nur für den Vertrag, mit dem er eingetragen wurde', () => {
  const eigene = { a: { kwh: 0.5, tarif: L.eigenerTarif(ac, e) } };
  nah(L.kosten(ac, e, eigene).summe, 15.44);
  assert.equal(L.kosten(ac, { ...e, vertrag: 'go' }, eigene), null);
});
test('Gebühr bei Go ist als unbekannt gekennzeichnet', () => {
  assert.equal(L.kosten(ion, { ...e, vertrag: 'go', paket: 'kein' }).gebuehr, null);
});
test('Blockiergebühr nach 60 Minuten', () => {
  const x = { ...e, kwh: 60, autoDc: 50 };
  nah(L.kosten(ion, x).block, (Math.round(60 / 35 * 60) - 60) * 0.11);
});
test('Preis lesen', () => {
  assert.equal(L.preisLesen('0,37'), 0.37);
  for (const t of ['', '37', '-1', '0', 'abc', '0,3x']) assert.equal(L.preisLesen(t), null);
});
test('Ortssuche', () => {
  const o = [['Köln', '50667', 1, 1, 40], ['Köln', '50668', 1, 1, 9], ['Bad Köstritz', '07586', 1, 1, 5]];
  assert.equal(L.orteSuchen(o, 'koln').length, 1);
  assert.equal(L.orteSuchen(o, '50668 Kö')[0][1], '50668');
  assert.equal(L.orteSuchen(o, 'köstr')[0][0], 'Bad Köstritz');
  assert.equal(L.orteSuchen([['Erftstadt', '50374', 1, 1, 30], ['Erfurt', '99084', 1, 1, 25], ['Erfurt', '99085', 2, 2, 25]], 'erf')[0][0], 'Erfurt');
  assert.equal(L.orteSuchen(o, 'x').length, 0);
});
test('Kacheln um einen Punkt enthalten die eigene', () => {
  assert.ok(L.kachelnUm({ lat: 50.98, lon: 11.03 }, 10).includes(L.kachel(50.98, 11.03)));
  assert.equal(L.kachelnUm({ lat: 50.75, lon: 11.25 }, 5).length, 1);
});
test('Belegung nur mit Live-Daten', () => {
  const s = { evse: ['X1', 'X2'] };
  assert.equal(L.belegung(s, null), null);
  assert.deepEqual(L.belegung(s, { punkte: { X1: { status: 'frei', preis: 0.6 }, X2: { status: 'belegt' } } }),
    { frei: 1, belegt: 1, defekt: 0, gesamt: 2, preis: 0.6 });
});

const KOPF = 'Ladeeinrichtungs-ID;Betreiber;Anzeigename (Karte);Status;Art der Ladeeinrichtung;Anzahl Ladepunkte;Nennleistung Ladeeinrichtung [kW];Inbetriebnahmedatum;Straße;Hausnummer;Adresszusatz;Postleitzahl;Ort;Kreis/kreisfreie Stadt;Bundesland;Breitengrad;Längengrad;Standortbezeichnung;Informationen zum Parkraum;Bezahlsysteme;Öffnungszeiten;Öffnungszeiten: Wochentage;Öffnungszeiten: Tageszeiten;Steckertypen1;Nennleistung Stecker1;EVSE-ID1;Public Key1;Steckertypen2;Nennleistung Stecker2;EVSE-ID2;Public Key2';
const CSV = ['Ladesäulenregister;;', 'Stand;;', KOPF,
  '1;IONITY GmbH;IONITY;In Betrieb;Schnellladeeinrichtung;2;350;01.01.2020;Teststr.;1;;99091;Erfurt;Erfurt;Thüringen;51,0301;10,9801;;;;247;;;DC Fahrzeugkupplung Typ Combo 2 (CCS);350;DE*ION*E1;;DC Fahrzeugkupplung Typ Combo 2 (CCS);350;DE*ION*E2;',
  '2;IONITY GmbH;IONITY;In Betrieb;Schnellladeeinrichtung;1;350;01.01.2020;Teststr.;1;;99091;Erfurt;Erfurt;Thüringen;51,0302;10,9802;;;;247;;;DC Fahrzeugkupplung Typ Combo 2 (CCS);350;DE*ION*E3;;;;;',
  '6;IONITY GmbH;IONITY;In Betrieb;Schnellladeeinrichtung;1;350;01.01.2020;Teststr.;-;;99091;Erfurt;Erfurt;Thüringen;51,0301;10,9801;;;;247;;;DC Megawatt Charging System (MCS);350;;;;;;',
  '7;IONITY GmbH;IONITY;In Betrieb;Schnellladeeinrichtung;1;350;01.01.2020;Teststr.;-;;99091;Erfurt;Erfurt;Thüringen;51,0301;10,9801;;;;247;;;DC Fahrzeugkupplung Typ Combo 2 (CCS);350;DE*ION*E4;;;;;',
  '3;"Stadt; Werke";;In Betrieb;Normalladeeinrichtung;2;44;01.01.2020;Müllerweg;2;;1067;Dresden;Dresden;Sachsen;51,05;13,73;;;;Keine Angabe;;;AC Typ 2 Steckdose, AC Schuko;22, 3.7;DE*SW*1;;AC Typ 2 Steckdose;22;;',
  '4;X;;Außer Betrieb;Normalladeeinrichtung;1;22;;A;1;;10115;Berlin;Berlin;Berlin;52,5;13,4;;;;;;;AC Typ 2 Steckdose;22;;;;;;',
  '5;Y;;In Betrieb;Normalladeeinrichtung;1;22;;A;1;;10115;Berlin;Berlin;Berlin;0;0;;;;;;;AC Typ 2 Steckdose;22;;;;;;'].join('\r\n') + '\r\n';
test('Register umwandeln: zusammenfassen, aussortieren, Umlaute', () => {
  const r = umwandeln(textAus(Buffer.from(CSV, 'latin1')));
  assert.equal(r.anzahl, 2);
  assert.equal(r.ionity.length, 1);
  const s = L.station(r.ionity[0]);
  assert.deepEqual([s.dc, s.ac, s.kw, s.stecker, s.zeiten, s.evse.length], [4, 0, 350, 'C', '24', 4]);
  const d = L.station(Object.values(r.kacheln).flat().find(z => z[5] === 'Dresden'));
  assert.deepEqual([d.betreiber, d.strasse, d.plz, d.kw, d.ac, d.stecker], ['Stadt; Werke', 'Müllerweg 2', '01067', 22, 2, '2S']);
  assert.equal(r.zaehler.ausserBetrieb, 1);
  assert.equal(r.zaehler.ohneOrt, 1);
});
test('Stecker erkennen', () => {
  assert.equal(steckerAus('DC Fahrzeugkupplung Typ Combo 2 (CCS)'), 'C');
  assert.equal(steckerAus('AC Typ 2 Fahrzeugkupplung'), '2');
});

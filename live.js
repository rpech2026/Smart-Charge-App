// Anschluss für Live-Daten (Belegung und Preise ohne Vertrag).
//
// Noch nicht angeschlossen. Solange LIVE_URL leer ist, zeigt die App "Keine Live-Daten".
// Die Mobilithek verlangt ein Zertifikat und darf nicht direkt aus dem Browser abgefragt
// werden. LIVE_URL zeigt später auf einen kleinen Zwischendienst, der so antwortet:
//   { "stand": "2026-12-30T15:00:00Z",
//     "punkte": { "DEIONE123401": { "status": "frei" | "belegt" | "defekt", "preis": 0.69 } } }
// Schlüssel ist die EVSE-ID aus dem Ladesäulenregister, ohne Sternchen und Leerzeichen, groß.
export const LIVE_URL = '';

export async function liveDaten(evse) {
  if (!LIVE_URL || !evse.length) return null;
  try {
    const r = await fetch(LIVE_URL, { method: 'POST', body: JSON.stringify({ evse }), signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

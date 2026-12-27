// Record and battle history, kept in this browser only.

const KEEP = 40;

export function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
export function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }

// { wins, losses, ties, streak, best }
export const record = () => ({ wins: 0, losses: 0, ties: 0, streak: 0, best: 0, ...read('fight-record', {}) });
export const results = () => read('fight-history', []);

export function summary() {
  const r = record();
  return { ...r, battles: r.wins + r.losses + r.ties };
}

// entry: { result: won | lost | tie, forfeit, turns, level, trainer, mine, foes }
export function remember(entry) {
  const r = record();
  if (entry.result === 'won') { r.wins++; r.streak++; r.best = Math.max(r.best, r.streak); }
  if (entry.result === 'lost') { r.losses++; r.streak = 0; }
  if (entry.result === 'tie') r.ties++;
  save('fight-record', r);
  save('fight-history', [{ at: Date.now(), ...entry }, ...results()].slice(0, KEEP));
}

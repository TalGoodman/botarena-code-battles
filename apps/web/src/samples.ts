/**
 * Canonical sample bots — single source of truth: the files live in
 * `samples/*.bot` at the repo root and are pulled in via Vite `?raw` imports
 * (Wave 2 brief: do not hand-copy). Each sample is editable in the editor;
 * edits apply to the in-memory slot, never to the file on disk.
 */
import chargerSource from '../../../samples/charger.bot?raw';
import evaderSource from '../../../samples/evader.bot?raw';
import sniperSource from '../../../samples/sniper.bot?raw';
import turretSource from '../../../samples/turret.bot?raw';

export interface SampleBot {
  /** Stable id used by the match-flow UI. */
  id: string;
  /** Display name. */
  name: string;
  /** One-line strategy note (from the file's header comment). */
  note: string;
  /** Raw BotScript v0 source. */
  source: string;
}

export const SAMPLE_BOTS: readonly SampleBot[] = [
  { id: 'turret', name: 'Turret', note: 'static turret — fires when a target is dead ahead', source: turretSource },
  { id: 'charger', name: 'Charger', note: 'spiral charge — closes distance, fires on contact', source: chargerSource },
  { id: 'sniper', name: 'Sniper', note: 'wide scan, long-range shots, evasive turns', source: sniperSource },
  { id: 'evader', name: 'Evader', note: 'flees close-range scans, circles erratically, fires opportunistically', source: evaderSource },
];

export function getSample(id: string): SampleBot {
  const found = SAMPLE_BOTS.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown sample bot: ${id}`);
  return found;
}
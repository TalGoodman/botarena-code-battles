/**
 * Match-flow controls: pick the two bots (each slot loads one of the four
 * canonical samples and stays editable in the editor), set arena size + seed,
 * and launch a match. Pure DOM wiring — no sim/pixi imports, so it is
 * testable without a renderer.
 */
import { SAMPLE_BOTS } from '../samples.js';
import type { SampleBot } from '../samples.js';

export interface MatchFlowOptions {
  /** Element that receives the whole match-flow UI (cleared on build). */
  host: HTMLElement;
  /** Current arena geometry + seed + walls preset (mutated in place by the inputs). */
  state: { width: number; height: number; seed: number; walls: boolean };
  /** Called when the user presses "Run match". */
  onRun: () => void;
  /** Called when a slot's sample selection changes: (slot, sample). */
  onSampleLoad: (slot: 0 | 1, sample: SampleBot) => void;
  /** Called when the active slot tab changes: (slot). */
  onSlotFocus: (slot: 0 | 1) => void;
}

export interface MatchFlow {
  /** Slot tab buttons (index 0/1). */
  slotTabs: HTMLButtonElement[];
  setActiveSlot(slot: 0 | 1): void;
  setRunning(running: boolean): void;
  setSlotSample(slot: 0 | 1, sampleName: string): void;
  getArenaState(): { width: number; height: number; seed: number; walls: boolean };
  destroy(): void;
}

const MIN_ARENA = 40;
const MAX_ARENA = 2000;
const MAX_SEED = 2_147_483_647;

function clampArena(n: number): number {
  if (!Number.isFinite(n)) return 200;
  return Math.min(MAX_ARENA, Math.max(MIN_ARENA, Math.round(n)));
}

export function createMatchFlow(opts: MatchFlowOptions): MatchFlow {
  const { host, state } = opts;
  host.innerHTML = '';

  const mkNum = (
    label: string,
    value: number,
    min: number,
    max: number,
  ): HTMLInputElement => {
    const wrap = document.createElement('label');
    wrap.className = 'field';
    const span = document.createElement('span');
    span.textContent = label;
    const input = document.createElement('input');
    input.type = 'number';
    input.value = String(value);
    input.min = String(min);
    input.max = String(max);
    wrap.append(span, input);
    return input;
  };

  // --- Arena + seed inputs -------------------------------------------------
  const arenaRow = document.createElement('div');
  arenaRow.className = 'match-flow__arena';
  const widthInput = mkNum('Arena W', state.width, MIN_ARENA, MAX_ARENA);
  const heightInput = mkNum('Arena H', state.height, MIN_ARENA, MAX_ARENA);
  const seedInput = mkNum('Seed', state.seed, 0, MAX_SEED);
  arenaRow.append(widthInput, heightInput, seedInput);

  // --- Walls preset toggle --------------------------------------------------
  const wallsWrap = document.createElement('label');
  wallsWrap.className = 'field field--walls';
  const wallsInput = document.createElement('input');
  wallsInput.type = 'checkbox';
  wallsInput.checked = state.walls;
  wallsInput.addEventListener('change', () => {
    state.walls = wallsInput.checked;
  });
  wallsWrap.append(wallsInput, document.createTextNode('Pillar walls'));
  arenaRow.appendChild(wallsWrap);

  const readArena = (): void => {
    state.width = clampArena(Number(widthInput.value));
    state.height = clampArena(Number(heightInput.value));
    const s = Number(seedInput.value);
    state.seed = Number.isFinite(s)
      ? Math.min(MAX_SEED, Math.max(0, Math.round(s)))
      : 0;
  };
  for (const input of [widthInput, heightInput, seedInput]) {
    input.addEventListener('change', readArena);
  }
  host.appendChild(arenaRow);

  // --- Bot slot tabs + sample selects --------------------------------------
  const slots = document.createElement('div');
  slots.className = 'match-flow__slots';
  const slotTabs: HTMLButtonElement[] = [];
  const selects: (HTMLSelectElement | null)[] = [null, null];

  for (let i = 0; i < 2; i++) {
    const slot = i as 0 | 1;
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'slot-tab';
    tab.textContent = `Bot ${slot === 0 ? 'A' : 'B'}`;
    tab.addEventListener('click', () => opts.onSlotFocus(slot));
    slotTabs.push(tab);

    const selectWrap = document.createElement('label');
    selectWrap.className = 'slot-sample';
    const select = document.createElement('select');
    for (const sample of SAMPLE_BOTS) {
      const option = document.createElement('option');
      option.value = sample.name;
      option.textContent = sample.name;
      select.appendChild(option);
    }
    select.addEventListener('change', () => {
      const sample = SAMPLE_BOTS.find((s) => s.name === select.value);
      if (sample) opts.onSampleLoad(slot, sample);
    });
    selects[slot] = select;
    selectWrap.append(document.createTextNode('Sample: '), select);

    const row = document.createElement('div');
    row.className = 'slot-row';
    row.append(tab, selectWrap);
    slots.appendChild(row);
  }

  // --- Run button -----------------------------------------------------------
  const runButton = document.createElement('button');
  runButton.type = 'button';
  runButton.className = 'btn btn--run';
  runButton.textContent = 'Run match';
  runButton.addEventListener('click', () => {
    readArena();
    opts.onRun();
  });
  slots.appendChild(runButton);
  host.appendChild(slots);

  return {
    slotTabs,
    setActiveSlot(slot) {
      slotTabs.forEach((tab, i) => tab.classList.toggle('is-active', i === slot));
    },
    setRunning(running) {
      runButton.disabled = running;
      runButton.textContent = running ? 'Match running…' : 'Run match';
    },
    setSlotSample(slot, sampleName) {
      const sel = selects[slot];
      if (sel) sel.value = sampleName;
    },
    getArenaState: () => ({ ...state }),
    destroy: () => {
      host.innerHTML = '';
    },
  };
}
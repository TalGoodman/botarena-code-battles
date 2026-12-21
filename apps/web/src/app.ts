/**
 * App orchestrator — wires the editor, match flow, playback controls, debug
 * console and the Pixi arena renderer around a MatchController.
 *
 * Structure for testability:
 *  - Pure logic lives in sim/match-controller.ts, sim/render-state.ts and
 *    botscript/diagnostics.ts (no DOM / no Pixi).
 *  - This module is the only place that touches the DOM + Pixi. Tests mock
 *    `pixi.js` and boot createApp() in jsdom to prove the module graph runs.
 */
import { compile } from '@botarena/lang';
import type { CompiledProgram } from '@botarena/lang';
import { DEFAULT_MAX_ENERGY, DEFAULT_TICK_LIMIT } from '@botarena/sim';
import type { ArenaConfig, MatchConfig, MatchResult } from '@botarena/sim';
import { SAMPLE_BOTS } from './samples.js';
import type { SampleBot } from './samples.js';
import { MatchController } from './sim/match-controller.js';
import { snapshotToRenderState, spawnRenderState } from './sim/render-state.js';
import type { RenderState } from './sim/render-state.js';
import { createArenaRenderer } from './render/pixi-arena.js';
import type { ArenaRenderer } from './render/pixi-arena.js';
import { createEditorPanel } from './ui/editor-panel.js';
import type { EditorPanel } from './ui/editor-panel.js';
import { createMatchFlow } from './ui/match-flow.js';
import type { MatchFlow } from './ui/match-flow.js';
import { createControls } from './ui/controls.js';
import type { Speed } from './ui/controls.js';
import { createDebugConsole } from './ui/debug-console.js';
import type { DebugConsole } from './ui/debug-console.js';

/** Matches @botarena/vm's DEFAULT_INSTRUCTION_BUDGET (not re-exported by sim). */
const INSTRUCTION_BUDGET = 100_000;
const ARENA_PX_WIDTH = 640;
const ARENA_PX_HEIGHT = 480;

export interface AppOptions {
  root: HTMLElement;
}

export interface AppHandle {
  /** Compile both slots and start a stepped match; false if either bot fails. */
  runMatch(): boolean;
  /** Advance exactly one tick (for the Step button / tests). */
  stepOnce(): void;
  play(): void;
  pause(): void;
  reset(): void;
  setSpeed(speed: Speed): void;
  getController(): MatchController | null;
  destroy(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

export function createApp(opts: AppOptions): AppHandle {
  const { root } = opts;
  root.innerHTML = '';

  // ----- state -------------------------------------------------------------
  const sources: [string, string] = [SAMPLE_BOTS[0]!.source, SAMPLE_BOTS[1]!.source];
  const slotSampleNames: [string, string] = [SAMPLE_BOTS[0]!.name, SAMPLE_BOTS[1]!.name];
  let activeSlot: 0 | 1 = 0;
  const arenaState = { width: 200, height: 200, seed: 12345, walls: false };
  let controller: MatchController | null = null;
  let renderer: ArenaRenderer | null = null;
  let rendererFailed = false;
  let lastRenderState: RenderState | null = null;
  let playing = false;
  let speed: Speed = 1;
  let rafId: number | null = null;
  let tickLimit = DEFAULT_TICK_LIMIT;
  let destroyed = false;

  // ----- DOM skeleton ------------------------------------------------------
  const layout = el('div', 'app-layout');
  const editorCol = el('div', 'col col--editor');
  const mainCol = el('div', 'col col--main');

  const editorTabs = el('div', 'editor-tabs');
  const tabA = el('button', 'slot-tab');
  tabA.type = 'button';
  tabA.textContent = 'Edit Bot A';
  const tabB = el('button', 'slot-tab');
  tabB.type = 'button';
  tabB.textContent = 'Edit Bot B';
  editorTabs.append(tabA, tabB);

  const editorHost = el('div', 'editor-host');
  const diagnosticsHost = el('div', 'diagnostics-host');
  editorCol.append(editorTabs, editorHost, diagnosticsHost);

  const matchFlowHost = el('div', 'match-flow');
  const arenaHost = el('div', 'arena-host');
  const controlsHost = el('div', 'controls');
  const debugHost = el('div', 'debug-host');
  const banner = el('div', 'banner');
  mainCol.append(matchFlowHost, arenaHost, controlsHost, debugHost, banner);

  layout.append(editorCol, mainCol);
  root.appendChild(layout);

  const setBanner = (text: string, kind: 'info' | 'error' | 'ok'): void => {
    banner.textContent = text;
    banner.className = `banner banner--${kind}`;
    banner.hidden = text.length === 0;
  };

  const pushRender = (state: RenderState): void => {
    lastRenderState = state;
    renderer?.render(state);
  };

  // ----- editor ------------------------------------------------------------
  const editor: EditorPanel = createEditorPanel({
    host: editorHost,
    diagnosticsHost,
    initialSource: sources[0]!,
    onDocChange(source) {
      sources[activeSlot] = source;
    },
    onDiagnostics(diags) {
      if (diags.length > 0) {
        setBanner(`${diags.length} diagnostic(s) in Bot ${activeSlot === 0 ? 'A' : 'B'} — fix before running.`, 'error');
      } else if (!controller) {
        setBanner('', 'info');
      }
    },
  });

  const refreshTabs = (): void => {
    tabA.classList.toggle('is-active', activeSlot === 0);
    tabB.classList.toggle('is-active', activeSlot === 1);
    tabA.textContent = `Edit Bot A (${slotSampleNames[0]})`;
    tabB.textContent = `Edit Bot B (${slotSampleNames[1]})`;
  };

  const focusSlot = (slot: 0 | 1): void => {
    if (slot === activeSlot) return;
    activeSlot = slot;
    editor.setSource(sources[slot]!);
    matchFlow.setActiveSlot(slot);
    refreshTabs();
  };

  tabA.addEventListener('click', () => focusSlot(0));
  tabB.addEventListener('click', () => focusSlot(1));

  // ----- match flow --------------------------------------------------------
  const matchFlow: MatchFlow = createMatchFlow({
    host: matchFlowHost,
    state: arenaState,
    onRun() {
      void runMatch();
    },
    onSampleLoad(slot, sample) {
      sources[slot] = sample.source;
      slotSampleNames[slot] = sample.name;
      matchFlow.setSlotSample(slot, sample.name);
      if (slot === activeSlot) editor.setSource(sample.source);
      refreshTabs();
    },
    onSlotFocus(slot) {
      focusSlot(slot);
    },
  });
  matchFlow.setActiveSlot(0);
  matchFlow.setSlotSample(0, slotSampleNames[0]!);
  matchFlow.setSlotSample(1, slotSampleNames[1]!);

  // ----- controls ----------------------------------------------------------
  const controls = createControls({
    host: controlsHost,
    onPlay() {
      play();
    },
    onPause() {
      pause();
    },
    onStep() {
      stepOnce();
    },
    onReset() {
      reset();
    },
    onSpeedChange(s) {
      speed = s;
    },
  });

  // ----- debug console -----------------------------------------------------
  const debug: DebugConsole = createDebugConsole({
    host: debugHost,
    botName(id) {
      const name = id === 0 ? slotSampleNames[0] : slotSampleNames[1];
      return `Bot ${id === 0 ? 'A' : 'B'} · ${name ?? 'custom'}`;
    },
  });

  // ----- renderer (async, Pixi) -------------------------------------------
  const currentArena = (): ArenaConfig => ({
    width: arenaState.width,
    height: arenaState.height,
    walls: arenaState.walls ? presetWalls(arenaState.width, arenaState.height) : [],
  });

  const initRenderer = async (): Promise<void> => {
    try {
      const r = await createArenaRenderer({
        host: arenaHost,
        width: ARENA_PX_WIDTH,
        height: ARENA_PX_HEIGHT,
        arena: currentArena(),
      });
      if (destroyed) {
        r.destroy();
        return;
      }
      renderer = r;
      r.setArena(currentArena());
      if (lastRenderState) r.render(lastRenderState);
      if (controller) pushRender(spawnRenderState(spawnsFor(), DEFAULT_MAX_ENERGY));
    } catch (err) {
      rendererFailed = true;
      setBanner(`Renderer unavailable (${String(err)}). Simulation + debug console still work.`, 'error');
    }
  };
  void initRenderer();

  // Resize handling (guarded: jsdom has no ResizeObserver).
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !renderer) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) renderer.resize(width, height);
    });
    resizeObserver.observe(arenaHost);
  }

  // ----- match lifecycle ---------------------------------------------------
  function spawnsFor(): { x: number; y: number; headingDeg: number }[] {
    const { width, height } = arenaState;
    return [
      { x: Math.round(width * 0.1), y: Math.round(height * 0.5), headingDeg: 0 },
      { x: Math.round(width * 0.9), y: Math.round(height * 0.5), headingDeg: 180 },
    ];
  }

  /** Symmetric pillar walls for the "walls" preset (deterministic, config order). */
  function presetWalls(width: number, height: number): { x: number; y: number; w: number; h: number }[] {
    const pw = Math.max(4, Math.round(width * 0.05));
    const ph = Math.max(4, Math.round(height * 0.18));
    const cx = Math.round(width / 2);
    return [
      { x: cx - pw, y: Math.round(height * 0.18), w: pw * 2, h: ph },
      { x: cx - pw, y: Math.round(height * 0.64), w: pw * 2, h: ph },
    ];
  }

  function compileSlot(slot: 0 | 1): CompiledProgram | null {
    const result = compile(sources[slot]!);
    if (!result.ok) {
      const first = result.diagnostics[0];
      setBanner(
        `Bot ${slot === 0 ? 'A' : 'B'} failed to compile: ${first ? `${first.code} ${first.name} at ${first.line}:${first.column} — ${first.message}` : 'unknown error'}`,
        'error',
      );
      return null;
    }
    return result.program;
  }

  function runMatch(): boolean {
    pause();
    const progA = compileSlot(0);
    const progB = progA === null ? null : compileSlot(1);
    if (progA === null || progB === null) return false;

    tickLimit = DEFAULT_TICK_LIMIT;
    const config: MatchConfig = {
      seed: arenaState.seed,
      arena: currentArena(),
      tickLimit,
      instructionBudget: INSTRUCTION_BUDGET,
      maxEnergy: DEFAULT_MAX_ENERGY,
      tanks: spawnsFor(),
    };
    controller = new MatchController({
      config,
      programs: [progA, progB],
      onSnapshot(snapshot) {
        pushRender(snapshotToRenderState(snapshot, DEFAULT_MAX_ENERGY));
        controls.setTick(snapshot.tick, tickLimit);
        debug.update(controller?.botStatuses() ?? [], snapshot.tick, snapshot.events, snapshot.hash);
      },
      onFinished(result) {
        finishMatch(result);
      },
    });

    renderer?.setArena(config.arena);
    pushRender(spawnRenderState(spawnsFor(), DEFAULT_MAX_ENERGY));
    controls.setTick(0, tickLimit);
    controls.setFinished(false);
    controls.setPlaying(false);
    debug.clear();
    debug.update(controller.botStatuses(), 0);
    setBanner(`Match ready — seed ${config.seed}, arena ${config.arena.width}×${config.arena.height}. Press Play.`, 'ok');
    return true;
  }

  function finishMatch(result: MatchResult): void {
    playing = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    controls.setPlaying(false);
    controls.setFinished(true);
    debug.showResult(result);
    const winner =
      result.winnerId === null
        ? 'draw — no survivor'
        : `Bot ${result.winnerId === 0 ? 'A' : 'B'} wins`;
    setBanner(`Match over: ${winner} · endReason=${result.endReason} · ${result.ticks} ticks`, 'ok');
  }

  function stepOnce(): void {
    if (!controller || controller.finished) return;
    pause();
    const snapshot = controller.step();
    if (snapshot === null) {
      // Match ended on this step; onFinished already fired.
      return;
    }
    controls.setTick(snapshot.tick, tickLimit);
    debug.update(controller.botStatuses(), snapshot.tick, snapshot.events, snapshot.hash);
  }

  function play(): void {
    if (!controller || controller.finished || playing) return;
    playing = true;
    controls.setPlaying(true);
    const frame = (): void => {
      if (destroyed || !playing || !controller) return;
      controller.stepMany(speed);
      const snap = controller.snapshot;
      if (snap) {
        controls.setTick(snap.tick, tickLimit);
        debug.update(controller.botStatuses(), snap.tick, snap.events, snap.hash);
      }
      if (controller.finished) return; // onFinished handles UI
      if (playing) rafId = requestAnimationFrame(frame);
    };
    rafId = requestAnimationFrame(frame);
  }

  function pause(): void {
    playing = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    controls.setPlaying(false);
  }

  function reset(): void {
    pause();
    if (!controller) return;
    controller.reset();
    pushRender(spawnRenderState(spawnsFor(), DEFAULT_MAX_ENERGY));
    controls.setTick(0, tickLimit);
    controls.setFinished(false);
    debug.clear();
    debug.update(controller.botStatuses(), 0);
    setBanner('Match reset — deterministic replay of the same seed.', 'info');
  }

  refreshTabs();
  controls.setTick(0, tickLimit);
  controls.setFinished(false);
  debug.update([], 0);

  return {
    runMatch,
    stepOnce,
    play,
    pause,
    reset,
    setSpeed(s) {
      speed = s;
      controls.setSpeed(s);
    },
    getController: () => controller,
    destroy() {
      destroyed = true;
      pause();
      resizeObserver?.disconnect();
      editor.destroy();
      matchFlow.destroy();
      controls.destroy();
      debug.destroy();
      renderer?.destroy();
      root.innerHTML = '';
    },
  };
}
/**
 * Match controller — pure logic around @botarena/sim's stepped runner.
 *
 * Owns the MatchStepper lifecycle, tracks per-bot VM status from sim events
 * (bot_error / budget_exhausted), and notifies subscribers on every tick and
 * on match end. No DOM, no Pixi — unit-testable in plain node.
 */
import { FIXED_SCALE, runMatchStepped } from '@botarena/sim';
import type {
  MatchConfig,
  MatchResult,
  MatchStepper,
  SimEvent,
  TickSnapshot,
} from '@botarena/sim';
import type { CompiledProgram } from '@botarena/lang';

/** Per-bot VM status derived from sim events (§7.3 / §8.3). */
export type BotVmStatus = 'running' | 'budget_exhausted' | 'error';

export interface BotTickStatus {
  tankId: number;
  alive: boolean;
  /** Energy in display units (fixed-point / FIXED_SCALE). */
  energy: number;
  fireCooldown: number;
  vmStatus: BotVmStatus;
}

/** One logged sim event with the tick it occurred on (debug console feed). */
export interface LoggedEvent {
  tick: number;
  event: SimEvent;
}

/** Cap on retained events so long matches don't grow the log unboundedly. */
export const MAX_LOGGED_EVENTS = 400;

export interface MatchControllerOptions {
  config: MatchConfig;
  programs: CompiledProgram[];
  /** Called after every successfully stepped tick. */
  onSnapshot?: (snapshot: TickSnapshot) => void;
  /** Called once when the match finishes (null snapshot after last tick). */
  onFinished?: (result: MatchResult) => void;
}

export class MatchController {
  private stepper: MatchStepper;
  private lastSnapshot: TickSnapshot | null = null;
  private finalResult: MatchResult | null = null;
  private vmStatuses: BotVmStatus[];
  private eventLog: LoggedEvent[] = [];
  private readonly onSnapshot?: (snapshot: TickSnapshot) => void;
  private readonly onFinished?: (result: MatchResult) => void;

  constructor(private readonly options: MatchControllerOptions) {
    this.stepper = runMatchStepped(options.config, options.programs);
    this.vmStatuses = options.config.tanks.map(() => 'running');
    this.onSnapshot = options.onSnapshot;
    this.onFinished = options.onFinished;
  }

  /** Advance exactly one tick; null once the match is finished. */
  step(): TickSnapshot | null {
    if (this.stepper.finished) return null;
    const snapshot = this.stepper.step();
    if (snapshot === null) {
      this.finalResult = this.stepper.result();
      this.onFinished?.(this.finalResult);
      return null;
    }
    this.lastSnapshot = snapshot;
    this.trackEventStatuses(snapshot.events);
    if (snapshot.events.length > 0) {
      for (const event of snapshot.events) {
        this.eventLog.push({ tick: snapshot.tick, event });
      }
      if (this.eventLog.length > MAX_LOGGED_EVENTS) {
        this.eventLog.splice(0, this.eventLog.length - MAX_LOGGED_EVENTS);
      }
    }
    this.onSnapshot?.(snapshot);
    return snapshot;
  }

  /** Advance n ticks (or until finished); returns ticks actually stepped. */
  stepMany(n: number): number {
    let stepped = 0;
    for (let i = 0; i < n; i++) {
      if (this.step() === null) break;
      stepped++;
    }
    return stepped;
  }

  /** Drain the match to completion (used by "fast-forward" / result display). */
  runToCompletion(): MatchResult {
    while (this.step() !== null) {
      /* drain */
    }
    return this.result();
  }

  get finished(): boolean {
    return this.stepper.finished;
  }

  result(): MatchResult {
    if (this.finalResult === null) this.finalResult = this.stepper.result();
    return this.finalResult;
  }

  /** Latest post-tick snapshot (null before the first step). */
  get snapshot(): TickSnapshot | null {
    return this.lastSnapshot;
  }

  /** Sim events seen so far (capped at MAX_LOGGED_EVENTS), oldest first. */
  events(): readonly LoggedEvent[] {
    return this.eventLog;
  }

  /** Per-bot VM statuses as of the latest snapshot. */
  botStatuses(): BotTickStatus[] {
    const tanks = this.lastSnapshot?.tanks ?? this.options.config.tanks.map((_, i) => ({
      id: i,
      x: 0,
      y: 0,
      headingMilli: 0,
      energy: 0,
      alive: true,
      fireCooldown: 0,
      botHash: '',
    }));
    return tanks.map((t, i) => ({
      tankId: t.id,
      alive: t.alive,
      energy: t.energy / FIXED_SCALE, // display units (fixed-point → f64)
      fireCooldown: t.fireCooldown,
      vmStatus: this.vmStatuses[i] ?? 'running',
    }));
  }

  /** Reset to a fresh match with the same config (deterministic replay). */
  reset(): void {
    this.stepper = runMatchStepped(this.options.config, this.options.programs);
    this.lastSnapshot = null;
    this.finalResult = null;
    this.vmStatuses = this.options.config.tanks.map(() => 'running');
    this.eventLog = [];
  }

  private trackEventStatuses(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'bot_error') {
        this.vmStatuses[e.tankId] = 'error';
      } else if (e.type === 'budget_exhausted') {
        // First occurrence only (§7.3): later ticks stay silent.
        if (this.vmStatuses[e.tankId] === 'running') {
          this.vmStatuses[e.tankId] = 'budget_exhausted';
        }
      }
    }
  }
}
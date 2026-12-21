/**
 * Per-bot debug console: per-tick status table, sim-event feed
 * (bullet_fired / bullet_hit / tank_destroyed / bot_error / budget_exhausted,
 * attributed to the owning bot), live tick hash, final match result and replay
 * tick hashes. Pure DOM wiring; data comes from MatchController.
 */
import type { BotTickStatus } from '../sim/match-controller.js';
import type { MatchResult, SimEvent } from '@botarena/sim';

export interface DebugConsoleOptions {
  /** Element that receives the console (cleared on build). */
  host: HTMLElement;
  /** Map tankId → display name (defaults to "Bot A"/"Bot B"). */
  botName?: (tankId: number) => string;
}

export interface DebugConsole {
  /** Refresh the per-bot status table, event feed and tick hash. */
  update(
    statuses: BotTickStatus[],
    tick: number,
    events?: readonly SimEvent[],
    hash?: string,
  ): void;
  /** Show the final match result + replay hashes. */
  showResult(result: MatchResult): void;
  clear(): void;
  destroy(): void;
}

const MAX_HASHES = 12;
const MAX_EVENT_ROWS = 60;

/** Human-readable one-liner for a sim event (bot attribution added by caller). */
export function formatEvent(e: SimEvent): string {
  switch (e.type) {
    case 'bullet_fired':
      return 'bullet_fired';
    case 'bullet_hit':
      return `bullet_hit bullet#${e.bulletId} → tank#${e.tankId} (damage ${e.damage})`;
    case 'tank_destroyed':
      return `tank_destroyed (tank#${e.tankId})`;
    case 'bot_error':
      return `bot_error ${e.code} (tank#${e.tankId})`;
    case 'budget_exhausted':
      return `budget_exhausted (tank#${e.tankId})`;
  }
}

/** Which bot an event belongs to (owner for fired bullets, victim otherwise). */
function eventBotId(e: SimEvent): number | null {
  switch (e.type) {
    case 'bullet_fired':
      return e.ownerId;
    case 'bullet_hit':
    case 'tank_destroyed':
    case 'bot_error':
    case 'budget_exhausted':
      return e.tankId;
  }
}

export function createDebugConsole(opts: DebugConsoleOptions): DebugConsole {
  const { host } = opts;
  host.innerHTML = '';

  const nameOf = opts.botName ?? ((id: number) => `Bot ${id === 0 ? 'A' : 'B'}`);

  const table = document.createElement('table');
  table.className = 'debug-table';
  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th>Bot</th><th>Alive</th><th>Energy</th><th>VM status</th></tr>';
  const tbody = document.createElement('tbody');
  table.append(thead, tbody);

  const statusLine = document.createElement('div');
  statusLine.className = 'debug-status';

  const eventTitle = document.createElement('div');
  eventTitle.className = 'debug-events__title';
  eventTitle.textContent = 'Sim events (newest last)';
  const eventList = document.createElement('ol');
  eventList.className = 'debug-events';
  const eventWrap = document.createElement('div');
  eventWrap.className = 'debug-events-wrap';
  eventWrap.append(eventTitle, eventList);

  const resultBox = document.createElement('div');
  resultBox.className = 'match-result';
  resultBox.hidden = true;

  host.append(table, statusLine, eventWrap, resultBox);

  function renderEvents(events: readonly SimEvent[]): void {
    eventList.innerHTML = '';
    const shown = events.slice(-MAX_EVENT_ROWS);
    for (const e of shown) {
      const li = document.createElement('li');
      const botId = eventBotId(e);
      const who = document.createElement('span');
      who.className = 'debug-event-bot';
      who.textContent = botId === null ? '?' : nameOf(botId);
      const detail = document.createElement('span');
      detail.className = `debug-event debug-event--${e.type}`;
      detail.textContent = formatEvent(e);
      li.append(who, detail);
      eventList.appendChild(li);
    }
    eventWrap.hidden = events.length === 0;
  }

  return {
    update(statuses, tick, events = [], hash) {
      tbody.innerHTML = '';
      if (statuses.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 4;
        cell.textContent = 'No match running.';
        row.appendChild(cell);
        tbody.appendChild(row);
        statusLine.textContent = '';
        renderEvents([]);
        return;
      }
      for (const st of statuses) {
        const row = document.createElement('tr');
        const name = document.createElement('td');
        name.textContent = nameOf(st.tankId);
        const alive = document.createElement('td');
        alive.textContent = st.alive ? 'yes' : 'no';
        alive.className = st.alive ? 'status-ok' : 'status-dead';
        const energy = document.createElement('td');
        energy.textContent = st.energy.toFixed(1);
        const vm = document.createElement('td');
        vm.textContent = st.vmStatus;
        vm.className =
          st.vmStatus === 'budget_exhausted' || st.vmStatus === 'error'
            ? 'status-warn'
            : '';
        row.append(name, alive, energy, vm);
        tbody.appendChild(row);
      }
      statusLine.textContent = hash
        ? `tick ${tick} · hash ${hash}`
        : `tick ${tick}`;
      renderEvents(events);
    },
    showResult(result) {
      const winner =
        result.winnerId === null
          ? 'Draw (no survivor)'
          : `${nameOf(result.winnerId)} wins`;
      const hashes = result.tickHashes.slice(-MAX_HASHES);
      resultBox.hidden = false;
      resultBox.textContent = '';
      const headline = document.createElement('div');
      headline.className = 'match-result__line';
      headline.textContent = `Match over — ${winner} · endReason: ${result.endReason} · ticks: ${result.ticks}`;
      const hashLine = document.createElement('div');
      hashLine.className = 'match-result__line match-result__hashes';
      hashLine.textContent = `Replay tick hashes (last ${hashes.length} of ${result.tickHashes.length}): ${
        hashes.length ? hashes.join(' … ') : '—'
      }`;
      resultBox.append(headline, hashLine);
      // Keep the final event feed visible too (full result events).
      renderEvents(result.events);
    },
    clear() {
      tbody.innerHTML = '';
      statusLine.textContent = '';
      renderEvents([]);
      resultBox.hidden = true;
      resultBox.textContent = '';
    },
    destroy: () => {
      host.innerHTML = '';
    },
  };
}
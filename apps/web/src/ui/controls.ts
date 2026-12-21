/**
 * Playback controls: play / pause / step / reset + speed selector
 * (ticks per frame) + tick counter. Pure DOM wiring.
 */
export const SPEEDS = [1, 2, 5, 10] as const;
export type Speed = (typeof SPEEDS)[number];

export interface ControlsOptions {
  host: HTMLElement;
  onPlay: () => void;
  onPause: () => void;
  onStep: () => void;
  onReset: () => void;
  onSpeedChange: (speed: Speed) => void;
}

export interface Controls {
  setPlaying(playing: boolean): void;
  setTick(tick: number, tickLimit: number): void;
  setFinished(finished: boolean): void;
  setSpeed(speed: Speed): void;
  destroy(): void;
}

export function createControls(opts: ControlsOptions): Controls {
  const { host } = opts;
  host.innerHTML = '';

  let playing = false;
  let finished = false;

  const mkBtn = (label: string, cls: string, onClick: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  };

  const playBtn = mkBtn('▶ Play', 'btn--play', opts.onPlay);
  const pauseBtn = mkBtn('⏸ Pause', 'btn--pause', opts.onPause);
  const stepBtn = mkBtn('⏭ Step', 'btn--step', opts.onStep);
  const resetBtn = mkBtn('↺ Reset', 'btn--reset', opts.onReset);

  const refresh = (): void => {
    playBtn.disabled = playing || finished;
    pauseBtn.disabled = !playing;
    stepBtn.disabled = playing || finished;
  };

  const speedWrap = document.createElement('label');
  speedWrap.className = 'field field--speed';
  const speedSpan = document.createElement('span');
  speedSpan.textContent = 'Speed';
  const speedSelect = document.createElement('select');
  for (const s of SPEEDS) {
    const option = document.createElement('option');
    option.value = String(s);
    option.textContent = `${s}x`;
    speedSelect.appendChild(option);
  }
  speedSelect.addEventListener('change', () => {
    const s = Number(speedSelect.value) as Speed;
    opts.onSpeedChange(SPEEDS.includes(s) ? s : 1);
  });
  speedWrap.append(speedSpan, speedSelect);

  const tickLabel = document.createElement('span');
  tickLabel.className = 'tick-counter';
  tickLabel.textContent = 'tick 0 / 0';

  host.append(playBtn, pauseBtn, stepBtn, resetBtn, speedWrap, tickLabel);
  refresh();

  return {
    setPlaying(p) {
      playing = p;
      refresh();
    },
    setTick(tick, tickLimit) {
      tickLabel.textContent = `tick ${tick} / ${tickLimit}`;
    },
    setFinished(f) {
      finished = f;
      if (f) playing = false;
      refresh();
    },
    setSpeed(speed) {
      speedSelect.value = String(speed);
    },
    destroy: () => {
      host.innerHTML = '';
    },
  };
}
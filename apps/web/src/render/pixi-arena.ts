/**
 * PixiJS 8 arena renderer.
 *
 * Consumes only RenderState (see ../sim/render-state.js) — never sim types —
 * so rendering stays decoupled from the sim and testable. The Application is
 * created lazily via createArenaRenderer(); tests mock `pixi.js`.
 */
import { Application, Container, Graphics } from 'pixi.js';
import { BULLET_RADIUS, TANK_RADIUS } from '@botarena/sim';
import type { ArenaConfig } from '@botarena/sim';
import type { RenderState } from '../sim/render-state.js';

/** Pure world→screen layout math (testable without Pixi). */
export interface Viewport {
  width: number;
  height: number;
  arena: ArenaConfig;
}

export interface Layout {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Fit `arena` (world units) into `width`x`height` px, centered. */
export function computeLayout(viewport: Viewport): Layout {
  const { width, height, arena } = viewport;
  const scale = Math.min(width / arena.width, height / arena.height);
  return {
    scale,
    offsetX: (width - arena.width * scale) / 2,
    offsetY: (height - arena.height * scale) / 2,
  };
}

export function worldToScreen(layout: Layout, x: number, y: number): { x: number; y: number } {
  return { x: layout.offsetX + x * layout.scale, y: layout.offsetY + y * layout.scale };
}

const COLORS = {
  background: 0x0d1117,
  arenaBg: 0x161b22,
  bounds: 0x30363d,
  wall: 0x4b5563,
  tankA: 0x22d3ee,
  tankB: 0xfb923c,
  tankDead: 0x374151,
  bullet: 0xf4f4f5,
  heading: 0xffffff,
  energyHi: 0x4ade80,
  energyLo: 0xef4444,
  energyBg: 0x111827,
};

export interface ArenaRenderer {
  /** Redraw dynamic layer (tanks + bullets) for one render state. */
  render(state: RenderState): void;
  /** Redraw static layer (bounds + walls) — call when arena changes. */
  setArena(arena: ArenaConfig): void;
  resize(width: number, height: number): void;
  destroy(): void;
}

export interface ArenaRendererOptions {
  host: HTMLElement;
  width: number;
  height: number;
  arena: ArenaConfig;
}

/**
 * Create the renderer. PixiJS 8 requires async init(); the returned promise
 * resolves once the canvas is attached and both layers are on stage.
 */
export async function createArenaRenderer(opts: ArenaRendererOptions): Promise<ArenaRenderer> {
  const app = new Application();
  await app.init({
    width: opts.width,
    height: opts.height,
    background: COLORS.background,
    antialias: true,
    // 'webgl' preference: canvas fallback keeps jsdom-ish environments usable.
    preference: ['webgl', 'canvas'],
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  opts.host.appendChild(app.canvas);

  const staticLayer = new Container();
  const dynamicLayer = new Container();
  staticLayer.sortableChildren = false;
  app.stage.addChild(staticLayer);
  app.stage.addChild(dynamicLayer);

  const staticGfx = new Graphics();
  const dynamicGfx = new Graphics();
  staticLayer.addChild(staticGfx);
  dynamicLayer.addChild(dynamicGfx);

  let arena = opts.arena;
  let viewport: Viewport = { width: opts.width, height: opts.height, arena };

  function drawStatic(): void {
    staticGfx.clear();
    const layout = computeLayout(viewport);
    const tl = worldToScreen(layout, 0, 0);
    const aw = arena.width * layout.scale;
    const ah = arena.height * layout.scale;
    // arena bounds
    staticGfx.rect(tl.x, tl.y, aw, ah).fill(COLORS.arenaBg);
    staticGfx.rect(tl.x, tl.y, aw, ah).stroke({ width: 2, color: COLORS.bounds });
    // walls (config order — deterministic)
    for (const wall of arena.walls) {
      const p = worldToScreen(layout, wall.x, wall.y);
      staticGfx
        .rect(p.x, p.y, Math.max(1, wall.w * layout.scale), Math.max(1, wall.h * layout.scale))
        .fill(COLORS.wall);
    }
  }

  function drawDynamic(state: RenderState): void {
    dynamicGfx.clear();
    const layout = computeLayout(viewport);

    for (const tank of state.tanks) {
      const p = worldToScreen(layout, tank.x, tank.y);
      const r = Math.max(2, TANK_RADIUS * layout.scale);

      if (!tank.alive) {
        dynamicGfx.circle(p.x, p.y, r).fill(COLORS.tankDead);
        continue;
      }

      const color = tank.id === 0 ? COLORS.tankA : COLORS.tankB;

      // body
      dynamicGfx.circle(p.x, p.y, r).fill(color);
      dynamicGfx.circle(p.x, p.y, r).stroke({ width: 1.5, color: 0x0b0e14 });

      // heading indicator line
      const rad = (tank.headingDeg * Math.PI) / 180;
      const hx = p.x + Math.cos(rad) * r * 1.6;
      const hy = p.y + Math.sin(rad) * r * 1.6;
      dynamicGfx.moveTo(p.x, p.y).lineTo(hx, hy).stroke({ width: 2, color: COLORS.heading });

      // energy bar above the tank
      const barW = r * 2.2;
      const barH = 3;
      const bx = p.x - barW / 2;
      const by = p.y - r - barH - 3;
      dynamicGfx.rect(bx, by, barW, barH).fill(COLORS.energyBg);
      const frac = Math.min(1, Math.max(0, tank.energyFraction));
      if (frac > 0) {
        dynamicGfx
          .rect(bx, by, barW * frac, barH)
          .fill(frac > 0.35 ? COLORS.energyHi : COLORS.energyLo);
      }
    }

    for (const bullet of state.bullets) {
      const p = worldToScreen(layout, bullet.x, bullet.y);
      const r = Math.max(1.5, BULLET_RADIUS * layout.scale * (0.7 + 0.6 * bullet.power));
      dynamicGfx.circle(p.x, p.y, r).fill(COLORS.bullet);
    }
  }

  drawStatic();

  return {
    render(state) {
      drawDynamic(state);
    },
    setArena(next) {
      arena = next;
      viewport = { ...viewport, arena: next };
      drawStatic();
    },
    resize(width, height) {
      viewport = { width, height, arena };
      app.renderer.resize(width, height);
      drawStatic();
    },
    destroy() {
      app.destroy(true, { children: true });
    },
  };
}
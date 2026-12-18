import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANIMATIONS, computePose, draw } from '@empoweredvote/ev-ui/bobit';
import type { DrawOpts } from '@empoweredvote/ev-ui/bobit';
import { LandingBobit } from './LandingBobit';
import { BOBIT_CFG, HOLD, MOTION, STILL_T } from './landingBobitMotion';

// The real engine, except `draw`: jsdom has no canvas to draw on, and the spy lets us read the
// joints and options each frame was drawn with.
vi.mock('@empoweredvote/ev-ui/bobit', async (orig) => ({
  ...(await orig<typeof import('@empoweredvote/ev-ui/bobit')>()),
  draw: vi.fn(),
}));
const drawSpy = vi.mocked(draw);

const STEPS = [
  { title: 'Pick an election', text: 'one' },
  { title: 'Read the quotes', text: 'two' },
  { title: 'Rank the candidates', text: 'three' },
];

// A canvas context that accepts any call, remembers assignments and logs composite-op changes.
let compositeOps: string[] = [];
function fakeContext(canvas: HTMLCanvasElement) {
  const store: Record<string | symbol, unknown> = { canvas };
  return new Proxy(store, {
    get: (t, p) => (p in t ? t[p] : () => undefined),
    set: (t, p, v) => { if (p === 'globalCompositeOperation') compositeOps.push(v); t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

// prefers-reduced-motion, switchable mid-test.
let reduce: { matches: boolean; set(v: boolean): void };
function installMatchMedia(initial: boolean) {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const mql = {
    matches: initial,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.delete(fn),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null,
  };
  window.matchMedia = vi.fn(() => mql) as unknown as typeof window.matchMedia;
  reduce = {
    get matches() { return mql.matches; },
    set(v: boolean) { mql.matches = v; act(() => { listeners.forEach((fn) => fn({ matches: v })); }); },
  };
}

const origMatchMedia = window.matchMedia;
const origGetContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
  drawSpy.mockClear();
  compositeOps = [];
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) { return fakeContext(this); } as unknown as typeof origGetContext;
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
  Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', { configurable: true, get: () => 284 });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks(); // the rAF spies wrap this test's fake clock
  vi.useRealTimers();
  window.matchMedia = origMatchMedia;
  HTMLCanvasElement.prototype.getContext = origGetContext;
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientWidth;
  delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).clientHeight;
  document.documentElement.classList.remove('dark');
});

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const stage = (c: HTMLElement) => c.querySelector('.rr-bobit__stage') as HTMLElement;
const lastDraw = () => drawSpy.mock.calls[drawSpy.mock.calls.length - 1];
const stillJointsFor = (i: number) => computePose(MOTION[i].pose(ANIMATIONS, STILL_T[i]), BOBIT_CFG, { x: 0, y: 0 });

describe('LandingBobit under reduced motion', () => {
  beforeEach(() => installMatchMedia(true));

  it('stays on step 1 and never starts an animation frame', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    render(<LandingBobit steps={STEPS} />);
    advance(10_000);
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    expect(raf).not.toHaveBeenCalled();
  });

  it("draws each step's still pose, once, and a click moves to the next step", () => {
    const { container } = render(<LandingBobit steps={STEPS} />);
    expect(drawSpy).toHaveBeenCalledTimes(1);
    expect(lastDraw()[1]).toEqual(stillJointsFor(0));
    expect(lastDraw()[2]).toEqual(BOBIT_CFG);
    advance(5_000);
    expect(drawSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(stage(container));
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(lastDraw()[1]).toEqual(stillJointsFor(1));
    fireEvent.click(stage(container));
    expect(screen.getByText('Step 3 of 3')).toBeInTheDocument();
    expect(lastDraw()[1]).toEqual(stillJointsFor(2));
  });

  it('draws the figure with rims in the default order, and cuts a rim around the book and the board', () => {
    const { container } = render(<LandingBobit steps={STEPS} />);
    const opts = lastDraw()[3] as DrawOpts;
    expect(opts.rim ?? 2).toBeGreaterThan(0);
    expect(opts.scale).toBeGreaterThan(0);
    expect(opts.order).toBeUndefined(); // the engine's default order, as in CTC
    expect(compositeOps).not.toContain('destination-out'); // step 1 holds nothing
    for (const step of [2, 3]) {
      compositeOps = [];
      fireEvent.click(stage(container));
      expect(compositeOps, `step ${step}`).toContain('destination-out');
    }
  });

  it('redraws on resize and on a theme change, and not otherwise', () => {
    render(<LandingBobit steps={STEPS} />);
    expect(drawSpy).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(drawSpy).toHaveBeenCalledTimes(2);
    act(() => { document.documentElement.classList.add('dark'); });
    return Promise.resolve().then(() => {
      expect(drawSpy).toHaveBeenCalledTimes(3);
    });
  });

  it('switching reduced motion off starts the loop and the timer', () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    render(<LandingBobit steps={STEPS} />);
    expect(raf).not.toHaveBeenCalled();
    reduce.set(false);
    expect(raf).toHaveBeenCalled();
    advance((HOLD + 0.5) * 1000);
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
  });
});

describe('LandingBobit with motion', () => {
  beforeEach(() => installMatchMedia(false));

  it('moves to the next step after HOLD seconds', () => {
    render(<LandingBobit steps={STEPS} />);
    advance((HOLD - 0.5) * 1000);
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
    advance(1000);
    expect(screen.getByText('Step 2 of 3')).toBeInTheDocument();
    expect(drawSpy.mock.calls.length).toBeGreaterThan(10);
  });

  it('switching reduced motion on stops the loop and draws the still pose', () => {
    render(<LandingBobit steps={STEPS} />);
    advance(1000);
    reduce.set(true);
    expect(lastDraw()[1]).toEqual(stillJointsFor(0));
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    const n = drawSpy.mock.calls.length;
    advance(10_000);
    expect(raf).not.toHaveBeenCalled();
    expect(drawSpy.mock.calls.length).toBe(n);
    expect(screen.getByText('Step 1 of 3')).toBeInTheDocument();
  });
});

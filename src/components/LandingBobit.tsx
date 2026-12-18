import { useEffect, useRef, useState } from 'react';
import { ANIMATIONS, computePose, draw as drawBobit, drawShadow, rimUnits } from '@empoweredvote/ev-ui/bobit';
import type { DrawOpts, Joints, Pose } from '@empoweredvote/ev-ui/bobit';
import { BOBIT_CFG, HOLD, HOP, MOTION, SPEED, STILL_T } from './landingBobitMotion';

/** "How it works" on the landing page: an animated Bobit (ev-ui's Bobit engine) walks
 *  through the three steps on his own, a logo color per step. Hover pauses the timer; a
 *  click makes him hop to the next step. Under reduced motion he stands still in each step's
 *  still pose and only a click moves him on. The figure is decorative: screen readers get the
 *  steps as a plain ordered list. Ported from the UX redesign prototype (#141, landing.html). */

export interface BobitStep { title: string; text: string }

export function LandingBobit({ steps }: { steps: BobitStep[] }) {
  const figureRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [swapKey, setSwapKey] = useState(0);

  useEffect(() => {
    const figure = figureRef.current, stage = stageRef.current, canvas = canvasRef.current, bubble = bubbleRef.current;
    if (!figure || !stage || !canvas || !bubble) return;
    const A = ANIMATIONS;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');

    let cur = 0, phase: 'pose' | 'walk' = 'pose', clock = 0, held = 0, hop = 9;
    let x: number | null = null, fromX = 0, toX = 0, dur = 1, face = 1;
    let paused = false, pointerX: number | null = null, visible = true, raf = 0, last = 0;

    // A step's color, read from the page's tokens so dark mode follows.
    const tone = (name: string) => getComputedStyle(canvas).getPropertyValue(name).trim() || '#00657C';
    const show = (i: number) => { setStep(i); setSwapKey((k) => k + 1); };

    function next(w: number) {
      cur = (cur + 1) % MOTION.length;
      show(cur);
      fromX = x ?? 0; toX = MOTION[cur].x * w;
      face = toX >= fromX ? 1 : -1;
      dur = Math.max(0.5, Math.abs(toX - fromX) / SPEED);
      phase = still.matches ? 'pose' : 'walk';
      if (still.matches) x = toX;
      clock = 0; held = 0;
    }

    // The open book, outlined in its own color so it stands out on a yellow Bobit.
    function drawBook(ctx: CanvasRenderingContext2D, bx: number, by: number, color: string, lw = 3.5) {
      ctx.save();
      ctx.translate(bx, by); ctx.rotate(-0.24);
      ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -2); ctx.lineTo(-21, -12); ctx.lineTo(-21, 4); ctx.lineTo(0, 13); ctx.closePath();
      ctx.moveTo(0, -2); ctx.lineTo(27, -9); ctx.lineTo(27, 8); ctx.lineTo(0, 13); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // The ranking board, 74 x 82 units centred on (0, 0): three rows slide into order, then
    // the top row lights up. With `outline` it draws only the board's shape (for the rim cut).
    function drawBoard(ctx: CanvasRenderingContext2D, color: string, t: number, outline = false, lw = 3.5) {
      const bw = 74, bh = 82;
      ctx.save();
      ctx.translate(-bw / 2, -bh / 2);
      ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = color; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.roundRect(0, 0, bw, bh, 9); ctx.fill(); ctx.stroke();
      if (outline) { ctx.restore(); return; }
      const cyc = t % 4;
      let k = Math.min(1, Math.max(0, (cyc - 0.8) / 0.7)); // 0 = shuffled, 1 = ranked
      k = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const widths = [1, 0.72, 0.46], shuffled = [1, 2, 0]; // bar i sits in row shuffled[i] before ranking
      const row = (n: number) => 13 + n * 23;
      for (let n = 0; n < 3; n++) {
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(14, row(n) + 6, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.font = '800 9px Manrope, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n + 1), 14, row(n) + 6.5);
      }
      for (let i = 0; i < 3; i++) {
        const y = row(shuffled[i]) + (row(i) - row(shuffled[i])) * k;
        const top = i === 0 && k >= 1 && cyc > 1.6;
        ctx.fillStyle = top ? tone('--color-ev-yellow') : 'rgba(122, 125, 146, .45)';
        ctx.beginPath(); ctx.roundRect(27, y + 2, 38 * widths[i], 8, 4); ctx.fill();
      }
      ctx.restore();
    }

    // The book and the board are drawn over the whole figure, as before the engine. (The
    // engine's prop hook would put them under the near arm.) Each gets a rim the engine's
    // width: its outline, widened by 2e, is erased from the figure first. The canvas holds
    // only the figure and its shadow, so the gap shows the page behind, like the engine's rims.
    // In figure units; the board un-mirrors itself so its digits read the right way.
    function drawProps(ctx: CanvasRenderingContext2D, j: Joints, e: number, color: string, board: boolean, book: string | undefined, t: number) {
      // `fn(c, lw)` draws the prop with outline width `lw`; the cut erases it 2e wider.
      const paint = (fn: (c: CanvasRenderingContext2D, lw?: number, outline?: boolean) => void) => {
        if (e > 0) {
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          fn(ctx, 3.5 + 2 * e, true);
          ctx.restore();
        }
        fn(ctx);
      };
      if (book) {
        const bx = (j.hR.x + j.hL.x) / 2, by = (j.hR.y + j.hL.y) / 2, bookColor = tone(book);
        paint((c, lw) => drawBook(c, bx, by, bookColor, lw));
      }
      if (board) {
        // held out past the near hand, 30 units up
        paint((c, lw, outline) => {
          c.save(); c.translate(j.hR.x + 26, j.hR.y - 30); c.scale(face, 1);
          drawBoard(c, color, t, outline, lw); c.restore();
        });
      }
    }

    function draw(w: number, h: number, pose: Pose, color: string, board: boolean, book: string | undefined, t: number) {
      const px = x ?? 0;
      const dpr = window.devicePixelRatio || 1;
      if (canvas!.width !== Math.round(w * dpr) || canvas!.height !== Math.round(h * dpr)) {
        canvas!.width = Math.round(w * dpr); canvas!.height = Math.round(h * dpr);
      }
      const ctx = canvas!.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const s = (h - 14) / 270, ground = h - 8;
      const lift = hop < HOP ? Math.sin(hop / HOP * Math.PI) * 22 : 0;
      drawShadow(ctx, px, ground, 34 * s * 2 * (1 - lift / 60), 'rgba(120, 125, 146, .18)');
      const j = computePose(pose, BOBIT_CFG, { x: 0, y: 0 });
      ctx.save();
      ctx.translate(px, ground - 112 * s - lift);
      ctx.scale(face * s, s);
      const opts: DrawOpts = { color, scale: s, dpr, order: 'leremy' }; // Leremy's order: head drawn last
      drawBobit(ctx, j, BOBIT_CFG, opts);
      drawProps(ctx, j, rimUnits(opts), color, board, book, t);
      ctx.restore();
      bubble!.style.setProperty('--tail', `${Math.min(88, Math.max(12, px / w * 100))}%`);
    }

    // Reduced motion: one drawing of the step's still pose, where the step stands.
    function drawStill() {
      const w = canvas!.clientWidth, h = canvas!.clientHeight;
      if (!w || !h || document.hidden) return;
      const m = MOTION[cur], t = STILL_T[cur];
      phase = 'pose'; x = m.x * w; hop = HOP;
      bubble!.style.setProperty('--progress', '0');
      draw(w, h, m.pose(A, t), tone(m.color), !!m.board, m.book, t);
    }

    function frame(now: number) {
      raf = 0;
      if (still.matches) { drawStill(); return; }
      const w = canvas!.clientWidth, h = canvas!.clientHeight;
      if (!w || !visible || document.hidden) return; // off screen: stop until shown again
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (x === null) x = MOTION[cur].x * w;
      clock += dt; hop += dt;
      if (!paused && phase === 'pose') held += dt;
      const m = MOTION[cur];
      let pose: Pose, board = false;
      if (phase === 'walk') {
        const k = Math.min(1, clock / dur);
        x = fromX + (toX - fromX) * k;
        pose = A.stroll.frame(clock);
        if (k >= 1) { phase = 'pose'; clock = 0; held = 0; }
      } else {
        if (paused && pointerX !== null && Math.abs(pointerX - x) > 24) face = pointerX > x ? 1 : -1;
        pose = m.pose(A, clock);
        board = !!m.board;
        if (held >= HOLD) next(w);
      }
      bubble!.style.setProperty('--progress', phase === 'pose' ? Math.min(1, held / HOLD).toFixed(3) : '0');
      draw(w, h, pose, tone(m.color), board, phase === 'pose' ? m.book : undefined, clock);
      start();
    }
    function start() { if (!raf) { if (!last) last = performance.now(); raf = requestAnimationFrame(frame); } }
    function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
    // Start (or resume) the loop, or under reduced motion draw the still once.
    function refresh() {
      if (still.matches) { stop(); drawStill(); } else { last = performance.now(); start(); }
    }

    const onEnter = () => { paused = true; };
    const onLeave = () => { paused = false; pointerX = null; };
    const onMove = (e: PointerEvent) => { pointerX = e.clientX - canvas.getBoundingClientRect().left; };
    // Every click counts: mid-walk he finishes the walk at once, then moves on.
    const onClick = () => {
      if (x === null) return;
      if (phase === 'walk') { x = toX; phase = 'pose'; }
      hop = still.matches ? HOP : 0;
      next(canvas.clientWidth);
      refresh();
    };
    // Switching reduced motion on mid-walk ends the walk where it was headed.
    const onMotionPref = () => {
      if (still.matches && phase === 'walk') { phase = 'pose'; clock = 0; held = 0; }
      refresh();
    };
    // The loop already redraws every frame; a still figure redraws on resize and theme change.
    const onRedraw = () => { if (still.matches) drawStill(); };
    figure.addEventListener('pointerenter', onEnter);
    figure.addEventListener('pointerleave', onLeave);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', refresh);
    still.addEventListener?.('change', onMotionPref);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(onRedraw); ro.observe(canvas); }
    else window.addEventListener('resize', onRedraw);
    // ThemeProvider toggles the `dark` class on <html>; step colors come from CSS variables.
    const mo = new MutationObserver(onRedraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    let io: IntersectionObserver | undefined;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver((entries) => { visible = entries[0].isIntersecting; if (visible) refresh(); });
      io.observe(canvas);
    }
    refresh();

    return () => {
      stop();
      io?.disconnect();
      ro?.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', onRedraw);
      still.removeEventListener?.('change', onMotionPref);
      figure.removeEventListener('pointerenter', onEnter);
      figure.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const s = steps[step] ?? steps[0];
  return (
    <figure ref={figureRef} className="rr-bobit">
      {/* Screen readers get the three steps as a plain list; the animation is decorative. */}
      <ol className="sr-only" aria-label="How it works">
        {steps.map((st) => <li key={st.title}>{st.title}. {st.text}</li>)}
      </ol>
      <div ref={bubbleRef} className="rr-bobit__bubble" aria-hidden="true"
        style={{ ['--step-color' as string]: `var(${MOTION[step]?.color ?? '--text-link'})` }}>
        <div key={swapKey} className="rr-bobit__swap">
          <span className="rr-bobit__step">Step {step + 1} of {steps.length}</span>
          <h3 className="rr-bobit__title">{s.title}</h3>
          <p className="rr-bobit__text">{s.text}</p>
        </div>
        <span className="rr-bobit__bar" aria-hidden="true"><i /></span>
      </div>
      <button ref={stageRef} className="rr-bobit__stage" type="button" tabIndex={-1} aria-hidden="true">
        <canvas ref={canvasRef} aria-hidden="true" />
      </button>
    </figure>
  );
}

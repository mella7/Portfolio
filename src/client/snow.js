// Winter: snow falls behind the page and piles up on the cards.
//
// It shows from 1 December to 6 January. The snowflake button turns it off
// and on, and `snow` in the terminal starts it at any time of the year.
//   - Flakes tumble and share the same slow gusts. Most fall behind the page;
//     a few close ones drift past in front, faint enough to read through. The
//     pointer pushes the ones near it.
//   - A cap of snow is a row of column heights. A near flake that meets a card
//     lands and raises the columns under it; the rest slowly fills up.
//   - The pointer clears only the snow it touches, which drops as crumbs.
// With reduced motion there are full caps, but nothing moves.

import { $, $$, clamp, reduceMotion, root, store } from "./util.js";

const LEDGES = ".card, .oss, .term-slot";

// Measures of a cap, in pixels of its own drawing.
const CAP = 26; // height of the drawing
const LINE = 12; // where snow meets the card: it grows up and down from here
const RISE = 7; // how far the drawing starts above the card
const STEP = 9; // width of one column

const FILL_S = 45; // seconds until an empty cap is full again
const REST_S = 2; // how long cleared snow stays away
const LANDING = 0.3; // flakes further away than this pass behind the cards

const inSeason = (date = new Date()) => date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
const random = (min, max) => min + Math.random() * (max - min);
const TAU = Math.PI * 2;

export function initSnow() {
  const toggle = $("#snow-toggle");
  if (!toggle) return;
  const season = inSeason();
  let on = season && store.get("snow") !== "off";

  let sky = null; // canvas behind the page
  let front = null; // canvas in front of the cards: close flakes and crumbs
  let sprites = [];
  let flakes = [];
  let crumbs = [];
  let caps = [];
  let running = false;
  let last = 0;
  let time = 0;
  let scrolled = 0;
  let push = 0; // wind made by the pointer
  let pointer = null;

  // ------------------------------------------------------------- drawing

  function makeCanvas(className) {
    const canvas = document.createElement("canvas");
    canvas.className = className;
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);
    requestAnimationFrame(() => canvas.classList.add("is-in"));
    return { canvas, ctx: canvas.getContext("2d") };
  }

  /** Uneven specks, drawn once: sharp ones for the distance, softer ones up close. */
  function makeSprites() {
    const colour = getComputedStyle(root).getPropertyValue("--snow-flake").trim() || "#fff";
    sprites = Array.from({ length: 14 }, (_, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext("2d");
      const corners = Array.from({ length: 7 }, (_, k) => {
        const angle = (k / 7) * TAU, reach = random(9, 15);
        return [24 + Math.cos(angle) * reach, 24 + Math.sin(angle) * reach];
      });
      const middle = ([a, b], [c, d]) => [(a + c) / 2, (b + d) / 2];
      ctx.fillStyle = ctx.shadowColor = colour;
      ctx.shadowBlur = (i / 13) * 9;
      ctx.beginPath();
      ctx.moveTo(...middle(corners[6], corners[0]));
      corners.forEach((corner, k) => ctx.quadraticCurveTo(...corner, ...middle(corner, corners[(k + 1) % 7])));
      ctx.fill();
      return canvas;
    });
  }

  function stamp(ctx, { x, y, size, spin, tilt, sprite }, alpha) {
    // The tilt squeezes the flake, as if it turned over in the air.
    const cos = Math.cos(spin), sin = Math.sin(spin), flat = 0.35 + 0.65 * Math.abs(Math.cos(tilt));
    const r = ctx.ratio * (size / 12);
    ctx.setTransform(cos * r, sin * r, -sin * r * flat, cos * r * flat, x * ctx.ratio, y * ctx.ratio);
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprites[sprite], -24, -24);
  }

  function wipe({ canvas, ctx }) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function makeFlake(y, close = false) {
    const depth = close ? random(1, 1.35) : Math.random() ** 1.7; // 0 far away, 1 near
    return {
      close,
      x: random(-40, window.innerWidth + 40), y, depth,
      size: 0.9 + depth * 2.3, speed: 20 + depth * 46, alpha: close ? random(0.4, 0.65) : 0.35 + depth * 0.6,
      sprite: Math.min(13, Math.round(depth * 13)), spin: random(0, TAU), turn: random(-0.9, 0.9), tilt: random(0, TAU), roll: random(0.8, 2.4),
      phase: random(0, TAU), pace: random(0.5, 1.2), sway: random(6, 20), vx: 0, vy: 0,
    };
  }

  function fit() {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    for (const { canvas, ctx } of [sky, front]) {
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      ctx.ratio = ratio;
    }
    const count = clamp(Math.round((window.innerWidth * window.innerHeight) / 7000), 40, 200);
    // Every fifth one is close. The order stays the same when the window changes size.
    while (flakes.length < count) flakes.push(makeFlake(random(0, window.innerHeight), flakes.length % 5 === 0));
    flakes.length = count;
  }

  // --------------------------------------------------------------- caps

  /** Give a cap its columns: how high each may grow, and how far it hangs over the card. */
  function shape(cap, width) {
    const count = Math.max(8, Math.round(width / STEP));
    const lumps = (size) => {
      // Random points far apart with soft curves between them.
      const points = Array.from({ length: Math.ceil(count / size) + 2 }, Math.random);
      return (i) => {
        const at = i / size, k = Math.floor(at), t = at - k;
        return points[k] + (points[k + 1] - points[k]) * t * t * (3 - 2 * t);
      };
    };
    const wide = lumps(9), fine = lumps(3), drip = lumps(5);
    const old = cap.height;
    cap.width = width;
    cap.count = count;
    cap.goal = Float32Array.from({ length: count }, (_, i) => 6 + wide(i) * 3.6 + fine(i) * 1.4);
    cap.hang = Float32Array.from({ length: count }, (_, i) => 3 + drip(i) ** 3 * 8);
    cap.rest = new Float32Array(count);
    // Keep what is there when the card changes size; a new cap starts thin.
    cap.height = Float32Array.from({ length: count }, (_, i) => (old ? old[Math.floor((i / count) * old.length)] : cap.goal[i] * (reduceMotion ? 1 : 0.4)));
    cap.dirty = true;
  }

  function place(cap) {
    const { ledge, el } = cap;
    const width = ledge.offsetWidth;
    el.toggleAttribute("hidden", width < 60);
    if (width < 60) return;
    if (cap.width !== width) {
      shape(cap, width);
      el.style.width = `${width}px`;
      el.setAttribute("viewBox", `0 0 ${width} ${CAP}`);
    }
    el.style.left = `${ledge.offsetLeft}px`;
    el.style.top = `${ledge.offsetTop - RISE}px`;
    draw(cap);
  }

  /** The outline: along the top from left to right, back along the underside. */
  function draw(cap) {
    const { count, width, height, goal, hang } = cap;
    const gap = (width - 6) / (count - 1);
    const points = [];
    const round = (i) => Math.sqrt(clamp((Math.min(i, count - 1 - i) + 0.35) / 1.8, 0, 1)); // round ends
    for (let i = 0; i < count; i++) points.push([3 + i * gap, LINE - height[i] * round(i)]);
    for (let i = count - 1; i >= 0; i--) points.push([3 + i * gap, LINE + hang[i] * Math.min(1, height[i] / goal[i]) * round(i)]);
    let d = "";
    points.forEach(([x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length];
      const mx = ((x + nx) / 2).toFixed(1), my = ((y + ny) / 2).toFixed(1);
      d += i ? `Q${x.toFixed(1)} ${y.toFixed(1)} ${mx} ${my}` : `M${mx} ${my}`;
    });
    const [x, y] = points[0];
    cap.path.setAttribute("d", `${d}Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + points[1][0]) / 2).toFixed(1)} ${((y + points[1][1]) / 2).toFixed(1)}Z`);
    cap.dirty = false;
  }

  /** Snow keeps settling, and steep edges slump a little. */
  function settle(cap, dt) {
    const { count, height, goal, rest } = cap;
    for (let i = 0; i < count; i++) {
      if (rest[i] > 0) {
        rest[i] -= dt;
        continue;
      }
      const before = height[i > 0 ? i - 1 : i], after = height[i < count - 1 ? i + 1 : i];
      const next = height[i] + ((before + after) / 2 - height[i]) * dt * 0.6 + (goal[i] / FILL_S) * dt;
      const value = Math.min(goal[i], next) + Math.max(0, height[i] - goal[i]) * (1 - dt * 0.5);
      if (Math.abs(value - cap.height[i]) > 0.0005) cap.dirty = true;
      height[i] = value;
    }
  }

  /** A flake landed at `x` pixels from the left of the cap. */
  function pile(cap, x, size) {
    const at = Math.round((x / cap.width) * (cap.count - 1));
    for (let k = -2; k <= 2; k++) {
      const i = at + k;
      if (i < 0 || i >= cap.count) continue;
      cap.rest[i] = Math.min(cap.rest[i], 0.4);
      cap.height[i] = Math.min(cap.goal[i] + 1.5, cap.height[i] + size * 0.5 * (1 - Math.abs(k) / 3));
    }
    cap.dirty = true;
  }

  /** Clear the snow around `x`; what goes falls down as crumbs, thrown the way the pointer moves. */
  function clear(cap, x, reach, vx) {
    let gone = 0;
    const gap = cap.width / cap.count;
    const from = Math.max(0, Math.floor((x - reach) / gap)), to = Math.min(cap.count - 1, Math.ceil((x + reach) / gap));
    for (let i = from; i <= to; i++) {
      const away = Math.abs(i * gap - x) / reach;
      if (away >= 1) continue;
      const taken = cap.height[i] * Math.min(1, (1 - away * away) * 1.4);
      cap.height[i] -= taken;
      cap.rest[i] = REST_S + away;
      gone += taken;
      const pieces = Math.min(3, Math.floor(taken * 0.45 + Math.random()));
      for (let n = 0; n < pieces && crumbs.length < 260; n++) {
        const powder = Math.random() < 0.45; // fine dust hangs in the air, lumps drop
        crumbs.push({
          x: cap.left + i * gap + random(-4, 4), y: cap.top + random(0, 8), powder,
          vx: vx * random(0.1, 0.45) + random(-22, 22), vy: random(-60, 10) - Math.abs(vx) * 0.05,
          size: powder ? random(0.8, 1.6) : random(1.6, 3.8), sprite: powder ? 12 : Math.floor(random(0, 8)),
          spin: random(0, TAU), turn: random(-5, 5), tilt: random(0, TAU), roll: random(2, 6), life: random(0.7, 1.5),
        });
      }
    }
    if (gone > 0.2) cap.dirty = true;
  }

  const watcher = new ResizeObserver(() => {
    // One card growing can move the others, so all of them are placed again.
    for (const cap of caps) place(cap);
  });

  function addCaps() {
    const NS = "http://www.w3.org/2000/svg";
    caps = $$(LEDGES).map((ledge) => {
      const el = document.createElementNS(NS, "svg");
      const path = document.createElementNS(NS, "path");
      el.setAttribute("class", "snowcap");
      el.setAttribute("aria-hidden", "true");
      el.append(path);
      // The cards are cut out with a mask, so the cap sits next to the card, not in it.
      ledge.parentElement.classList.add("has-snow");
      ledge.after(el);
      requestAnimationFrame(() => el.classList.add("is-in"));
      const cap = { ledge, el, path, width: 0, height: null, left: 0, top: 0, seen: false, dirty: false };
      place(cap);
      return cap;
    });
    for (const { ledge } of caps) watcher.observe(ledge);
  }

  // ------------------------------------------------------------- moving

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    time += dt;
    const width = window.innerWidth, height = window.innerHeight;
    const moved = clamp(window.scrollY - scrolled, -160, 160);
    scrolled = window.scrollY;
    push *= Math.exp(-dt * 1.1);
    // Everything leans into the same slow gusts, with a stronger one now and then.
    const gust = 11 * Math.sin(time * 0.21) + 7 * Math.sin(time * 0.53 + 1.3) + 34 * Math.max(0, Math.sin(time * 0.13 + 4)) ** 6;

    for (const cap of caps) {
      const box = cap.ledge.getBoundingClientRect();
      cap.left = box.left;
      cap.top = box.top;
      cap.seen = cap.width > 0 && box.width > 0 && box.top > -20 && box.top < height + 20;
    }

    wipe(sky);
    wipe(front);
    for (const f of flakes) {
      f.phase += f.pace * dt;
      f.spin += f.turn * dt;
      f.tilt += f.roll * dt;
      const calm = Math.exp(-dt * 1.8);
      f.vx *= calm;
      f.vy *= calm;
      const was = f.y;
      // A flake slides sideways and sinks slower at the ends of each swing.
      f.x += ((gust + push) * (0.35 + f.depth) + Math.sin(f.phase) * f.sway + f.vx) * dt;
      f.y += (f.speed * (0.78 + 0.34 * Math.abs(Math.sin(f.phase))) + f.vy) * dt;
      if (f.depth > LANDING && !f.close) {
        const ledge = caps.find((cap) => cap.seen && was <= cap.top && f.y > cap.top && f.x > cap.left + 4 && f.x < cap.left + cap.width - 4);
        if (ledge) {
          pile(ledge, f.x - ledge.left, f.size);
          Object.assign(f, makeFlake(random(-30, -6)));
          continue;
        }
      }
      f.y -= moved * (0.06 + f.depth * 0.34);
      if (f.y > height + 8) Object.assign(f, makeFlake(random(-20, -6), f.close));
      else if (f.y < -60) f.y = height + 6;
      if (f.x > width + 44) f.x = -40;
      else if (f.x < -44) f.x = width + 40;
      stamp(f.close ? front.ctx : sky.ctx, f, f.alpha);
    }

    for (const cap of caps) {
      if (!cap.seen) continue;
      settle(cap, dt);
      if (cap.dirty) draw(cap);
    }

    crumbs = crumbs.filter((c) => c.life > 0 && c.y < height + 10);
    for (const c of crumbs) {
      const drag = Math.exp(-dt * (c.powder ? 3.2 : 0.6));
      c.vx = c.vx * drag + (c.powder ? gust * 0.6 * dt : 0);
      c.vy = c.vy * drag + (c.powder ? 90 : 560) * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt - moved;
      c.spin += c.turn * dt;
      c.tilt += c.roll * dt;
      c.life -= dt;
      stamp(front.ctx, c, clamp(c.life * 2, 0, 1) * (c.powder ? 0.6 : 1));
    }
  }

  function onPointer(event) {
    const from = pointer;
    pointer = { x: event.clientX, y: event.clientY, t: event.timeStamp };
    if (!from || pointer.t - from.t > 250) return;
    const dt = Math.max(8, pointer.t - from.t) / 1000;
    const vx = clamp((pointer.x - from.x) / dt, -1600, 1600), vy = clamp((pointer.y - from.y) / dt, -1600, 1600);
    push = clamp(push + vx * 0.006, -60, 60);

    // Air dragged along by the pointer.
    for (const f of flakes) {
      const near = 1 - Math.hypot(f.x - pointer.x, f.y - pointer.y) / 130;
      if (near <= 0) continue;
      f.vx = clamp(f.vx + vx * near * 0.09, -260, 260);
      f.vy = clamp(f.vy + vy * near * 0.09, -200, 200);
    }

    // Walk along the pointer's path, so a quick swipe leaves no gaps.
    const steps = Math.max(1, Math.ceil(Math.hypot(pointer.x - from.x, pointer.y - from.y) / 10));
    const reach = 20 + Math.min(26, Math.abs(vx) / 45);
    for (const cap of caps) {
      if (!cap.seen) continue;
      for (let s = 1; s <= steps; s++) {
        const x = from.x + ((pointer.x - from.x) * s) / steps, y = from.y + ((pointer.y - from.y) * s) / steps;
        if (y < cap.top - RISE - 5 || y > cap.top + CAP - RISE || x < cap.left - 8 || x > cap.left + cap.width + 8) continue;
        clear(cap, x - cap.left, reach, vx);
      }
    }
  }

  // ------------------------------------------------------------- on, off

  function start() {
    if (root.classList.contains("is-snowing")) return;
    root.classList.add("is-snowing");
    addCaps();
    if (reduceMotion) return;
    sky = makeCanvas("snow");
    front = makeCanvas("snow snow--front");
    makeSprites();
    fit();
    scrolled = window.scrollY;
    last = performance.now();
    running = true;
    requestAnimationFrame(frame);
    window.addEventListener("pointermove", onPointer, { passive: true });
  }

  function stop() {
    running = false;
    root.classList.remove("is-snowing");
    window.removeEventListener("pointermove", onPointer);
    watcher.disconnect();
    for (const el of [...caps.map((cap) => cap.el), sky?.canvas, front?.canvas]) {
      el?.classList.remove("is-in");
      setTimeout(() => el?.remove(), 600);
    }
    sky = front = pointer = null;
    caps = [];
    flakes = [];
    crumbs = [];
  }

  function set(value) {
    on = value;
    toggle.hidden = !season && !on;
    toggle.setAttribute("aria-pressed", String(on));
    if (on) start();
    else stop();
  }

  toggle.addEventListener("click", () => {
    set(!on);
    store.set("snow", on ? "on" : "off");
  });
  document.addEventListener("snow:set", (event) => set(event.detail ?? !on));
  document.addEventListener("appearance:change", () => running && makeSprites());
  window.addEventListener("resize", () => running && fit());
  set(on);
}

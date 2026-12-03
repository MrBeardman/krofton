/**
 * Every change of the page's layout goes through here, so that nothing jumps (FLIP, transform and opacity only).
 * What may move: the children of every [data-flow] inside `root`, and whatever follows `root` on the page.
 * New blocks fade in, removed ones fade out where they stood. Interruptible; reduced motion and keyboard only fade.
 * [data-flow-box] = a card with its own background: its lower edge moves with the content.
 */
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
const MOVE = 240;
const OUT = 120;
const ID = 'flow';
const leaving = new Map<HTMLElement, () => void>();

/** html[data-keys] while the visitor works with the keyboard (site.css reads it too). */
const page = document.documentElement;
addEventListener('keydown', () => page.toggleAttribute('data-keys', true), true);
addEventListener('pointerdown', () => page.toggleAttribute('data-keys', false), true);

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || page.hasAttribute('data-keys');
const shown = (el: Element) => el.getClientRects().length > 0;
const near = (r: DOMRect) => r.bottom > -200 && r.top < innerHeight + 200;

function blocks(root: HTMLElement): Set<HTMLElement> {
  const set = new Set<HTMLElement>();
  const own = [...root.querySelectorAll<HTMLElement>('[data-flow]')];
  if (root.hasAttribute('data-flow')) own.unshift(root);
  for (const box of own) for (const c of box.children) set.add(c as HTMLElement);
  // the parts of the page after the root, at every level
  for (let el: HTMLElement | null = root; el && el !== document.body; el = el.parentElement)
    for (let n = el.nextElementSibling; n; n = n.nextElementSibling)
      if (!/^(SCRIPT|STYLE|DIALOG|TEMPLATE)$/.test(n.tagName) && getComputedStyle(n).position !== 'fixed')
        set.add(n as HTMLElement);
  return set;
}

/** Cards and page parts around the change: what their lower edge must not do is jump. */
function frames(root: HTMLElement): HTMLElement[] {
  const set = new Set<HTMLElement>(root.querySelectorAll<HTMLElement>('[data-flow-box]'));
  for (let el: HTMLElement | null = root; el && el !== document.body; el = el.parentElement)
    if (el.matches('[data-flow-box], section')) set.add(el);
  return [...set].filter(shown);
}

function resize(el: HTMLElement, d: number) {
  const timing = { duration: MOVE, easing: EASE, id: ID };
  const s = getComputedStyle(el);
  if (d > 0) {
    if (!el.matches('[data-flow-box]')) return;
    el.animate(
      [{ clipPath: `inset(-90px -90px ${d}px -90px)` }, { clipPath: 'inset(-90px -90px -90px -90px)' }],
      timing,
    );
    return;
  }
  // the page part was taller: its own colour fills the strip that closes
  if (s.backgroundColor === 'rgba(0, 0, 0, 0)') return;
  const rest = s.boxShadow === 'none' ? '' : `, ${s.boxShadow}`;
  el.animate(
    [{ boxShadow: `0 ${-d}px 0 0 ${s.backgroundColor}${rest}` }, { boxShadow: `0 0 0 0 ${s.backgroundColor}${rest}` }],
    timing,
  );
}

/** A page that gets shorter than the scroll position allows would snap: it stays tall until a smooth scroll is done. */
let release = 0;
function holdHeight(before: number, y: number) {
  const body = document.body;
  clearTimeout(release);
  body.style.minHeight = '';
  const max = page.scrollHeight - innerHeight;
  if (y <= max + 1) return;
  // all before the next paint: tall again, back to the same place, then the glide up
  body.style.minHeight = `${before}px`;
  scrollTo({ top: y, behavior: 'instant' });
  scrollTo({ top: max, behavior: calm() ? 'instant' : 'smooth' });
  release = window.setTimeout(() => (body.style.minHeight = ''), 900);
}

function leave(el: HTMLElement, parent: HTMLElement, was: DOMRect) {
  const gone = !el.isConnected;
  if (gone) parent.append(el);
  const box = (parent.closest('[data-flow]') ?? parent) as HTMLElement;
  const at = box.getBoundingClientRect();
  const old = el.getAttribute('style');
  el.hidden = false;
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'absolute',
    margin: '0',
    left: `${was.left - at.left - box.clientLeft + box.scrollLeft}px`,
    top: `${was.top - at.top - box.clientTop + box.scrollTop}px`,
    width: `${was.width}px`,
    height: `${was.height}px`,
    pointerEvents: 'none',
  });
  const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT, easing: EASE, fill: 'forwards', id: ID });
  const end = () => {
    if (leaving.get(el) !== end) return;
    leaving.delete(el);
    a.cancel();
    el.inert = false;
    el.removeAttribute('aria-hidden');
    if (old === null) el.removeAttribute('style');
    else el.setAttribute('style', old);
    if (gone) el.remove();
    else el.hidden = true;
  };
  leaving.set(el, end);
  a.onfinish = end;
}

export function smooth(root: HTMLElement, change: () => void) {
  for (const end of [...leaving.values()]) end();
  const was = new Map<HTMLElement, { rect: DOMRect; parent: HTMLElement }>();
  const keyed = new Map<string, DOMRect>();
  const before = blocks(root);
  for (const el of before) {
    if (!shown(el)) continue;
    const rect = el.getBoundingClientRect();
    was.set(el, { rect, parent: el.parentElement! });
    if (el.dataset.flowKey) keyed.set(el.dataset.flowKey, rect);
  }
  for (const el of before) for (const a of el.getAnimations()) if (a.id === ID) a.cancel();
  const boxes = new Map(frames(root).map((el) => [el, el.getBoundingClientRect().height]));
  for (const el of boxes.keys()) for (const a of el.getAnimations()) if (a.id === ID) a.cancel();
  const tall = page.scrollHeight;
  const y = scrollY;
  document.body.style.minHeight = `${tall}px`;

  change();

  void document.body.offsetHeight;
  holdHeight(tall, y);
  // the browser may have kept another block in place (scroll anchoring): the page itself must not move
  if (Math.abs(scrollY - y) > 0.5 && !document.body.style.minHeight) scrollTo({ top: y, behavior: 'instant' });

  const after = [...blocks(root)].filter(shown);
  const keys = new Set(after.map((el) => el.dataset.flowKey).filter(Boolean));
  const still = calm();
  const now = new Map(after.map((el) => [el, el.getBoundingClientRect()]));
  const shift = new Map<HTMLElement, { x: number; y: number }>();
  for (const el of after) {
    const r = now.get(el)!;
    const w = was.get(el)?.rect ?? keyed.get(el.dataset.flowKey ?? '');
    if (w) shift.set(el, { x: w.left - r.left, y: w.top - r.top });
  }
  // a block inside a block that moves is already carried by it
  const carried = (el: HTMLElement) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (shift.has(p)) return shift.get(p)!;
    return { x: 0, y: 0 };
  };
  const plays: [HTMLElement, Keyframe[], KeyframeAnimationOptions][] = [];
  for (const el of after) {
    const r = now.get(el)!;
    const s = shift.get(el);
    if (!s) {
      if (near(r))
        plays.push([
          el,
          [{ opacity: 0, transform: still ? 'none' : 'translateY(-6px)' }, {}],
          { duration: MOVE - 40, delay: still ? 0 : 40, easing: EASE, fill: 'backwards', id: ID },
        ]);
      continue;
    }
    if (still) continue;
    const c = carried(el);
    const x = s.x - c.x;
    const y = s.y - c.y;
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
    const w = new DOMRect(r.x + s.x, r.y + s.y, r.width, r.height);
    if (!near(r) && !near(w)) continue;
    // from far away it would only flash by
    const far = Math.abs(y) > innerHeight * 1.2;
    plays.push([
      el,
      far ? [{ opacity: 0 }, {}] : [{ transform: `translate(${x}px, ${y}px)` }, {}],
      { duration: MOVE, easing: EASE, id: ID },
    ]);
  }
  for (const [el, { rect, parent }] of was) {
    if (shown(el) || !near(rect) || (el.dataset.flowKey && keys.has(el.dataset.flowKey))) continue;
    // inside something that leaves as a whole, or that is gone itself
    if (!parent.isConnected || !shown(parent)) continue;
    leave(el, parent, rect);
  }
  for (const [el, keyframes, timing] of plays) el.animate(keyframes, timing);
  if (!still)
    for (const [el, h] of boxes) {
      const d = shown(el) ? el.getBoundingClientRect().height - h : 0;
      if (Math.abs(d) > 0.5) resize(el, d);
    }
}

/** A message that appears or changes pushes the rest of the page gently. Other scripts may write into it. */
export function status(el: HTMLElement) {
  const form = el.closest<HTMLElement>('form')!;
  form.parentElement!.toggleAttribute('data-flow', true);
  const read = () => ({ text: el.textContent, cls: el.className });
  const write = (v: ReturnType<typeof read>) => {
    el.textContent = v.text;
    el.className = v.cls;
  };
  let last = read();
  const seen = new MutationObserver(() => {
    const now = read();
    if (now.text === last.text && now.cls === last.cls) return;
    // back to what is on the screen, so that it can be measured before the change
    write(last);
    smooth(form, () => write(now));
    last = now;
    seen.takeRecords();
  });
  seen.observe(el, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
}

/** A fold opens and closes without a jump. Where CSS can do it (site.css), CSS does it. */
export function foldable(d: HTMLDetailsElement) {
  if (CSS.supports('interpolate-size: allow-keywords')) return;
  const inside = () => [...d.children].filter((c) => c.tagName !== 'SUMMARY') as HTMLElement[];
  d.querySelector('summary')!.addEventListener('click', (e) => {
    e.preventDefault();
    if (!d.open) {
      smooth(d, () => (d.open = true));
      for (const c of inside()) c.animate([{ opacity: 0 }, {}], { duration: MOVE - 40, easing: EASE });
      return;
    }
    const outs = inside().map((c) =>
      c.animate([{}, { opacity: 0 }], { duration: OUT, easing: EASE, fill: 'forwards' }),
    );
    Promise.all(outs.map((a) => a.finished)).then(() => {
      smooth(d, () => (d.open = false));
      outs.forEach((a) => a.cancel());
    });
  });
}

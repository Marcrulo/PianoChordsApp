// Minimal DOM helpers.
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export function toast(message: string, ms = 2600): void {
  const t = h('div', { class: 'toast', role: 'status' }, message);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** Stack of open overlays, so the Android back button can close the topmost one. */
const overlays: (() => void)[] = [];

export function openSheet(content: HTMLElement, cls = ''): () => void {
  const backdrop = h('div', { class: 'backdrop' });
  const sheet = h('div', { class: `sheet ${cls}`, role: 'dialog' }, h('div', { class: 'grab' }), content);
  const close = () => {
    const i = overlays.indexOf(close);
    if (i >= 0) overlays.splice(i, 1);
    backdrop.classList.remove('show');
    sheet.classList.remove('show');
    setTimeout(() => {
      backdrop.remove();
      sheet.remove();
    }, 250);
  };
  backdrop.addEventListener('click', close);
  document.body.append(backdrop, sheet);
  requestAnimationFrame(() => {
    backdrop.classList.add('show');
    sheet.classList.add('show');
  });
  overlays.push(close);
  return close;
}

let closeOpenPopover: (() => void) | null = null;

/**
 * Tooltip-style popover anchored above an element, in document coordinates so it scrolls with the
 * page. Closes on any tap outside,
 * on the back button, or when another popover opens.
 */
export function openPopover(anchor: HTMLElement, content: HTMLElement, cls = ''): () => void {
  const toggleOff = anchor.classList.contains('tip-open');
  closeOpenPopover?.();
  if (toggleOff) return () => {}; // tapping the same anchor again just closes it
  const pop = h('div', { class: `popover ${cls}`, role: 'tooltip' }, content);
  const arrow = h('div', { class: 'popover-arrow' });
  pop.append(arrow);
  document.body.append(pop);

  const a = anchor.getBoundingClientRect();
  const p = pop.getBoundingClientRect();
  const margin = 8;
  const gap = 10;
  // Always above the anchor (it may overlap the sticky header); never past the top of the document.
  const left = Math.min(Math.max(margin, a.left + a.width / 2 - p.width / 2), window.innerWidth - p.width - margin);
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${Math.max(margin, a.top + window.scrollY - gap - p.height)}px`;
  arrow.style.left = `${Math.min(Math.max(14, a.left + a.width / 2 - left), p.width - 14)}px`;
  anchor.classList.add('tip-open');

  // A tap elsewhere closes it; a scroll gesture produces no click, so scrolling keeps it open.
  const onTap = (e: MouseEvent) => {
    const t = e.target as Node;
    if (!pop.contains(t) && !anchor.contains(t)) close();
  };
  const close = () => {
    const i = overlays.indexOf(close);
    if (i >= 0) overlays.splice(i, 1);
    if (closeOpenPopover === close) closeOpenPopover = null;
    document.removeEventListener('click', onTap, true);
    anchor.classList.remove('tip-open');
    pop.classList.remove('show');
    setTimeout(() => pop.remove(), 150);
  };
  document.addEventListener('click', onTap, true);
  requestAnimationFrame(() => pop.classList.add('show'));
  overlays.push(close);
  closeOpenPopover = close;
  return close;
}

/** Close the topmost overlay. Returns false if none was open. */
export function closeTopOverlay(): boolean {
  const close = overlays[overlays.length - 1];
  if (!close) return false;
  close();
  return true;
}

export const icon = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
};

export function iconButton(svg: string, label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { class: `icon-btn ${cls}`, 'aria-label': label, title: label, onclick: onclick as EventListener });
  b.innerHTML = svg;
  return b;
}

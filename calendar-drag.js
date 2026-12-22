/**
 * 日历上的拖拽（v4.1）：鼠标按住就拖，手指长按再拖，Esc 作罢。
 * 落在当天顶上的一栏（或月历的格子）只定哪天；落在时间轴上按 15 分钟对齐，定到几点。
 * 只管手势与落点，不认识数据：元素上写 data-drag="种类:编号"，落点交给 onDrop。
 */
const QUARTER = 15 * 60000;
const clock = ms => new Date(ms + 8 * 3600000).toISOString().slice(11, 16);

/** 时间轴上的落点：光标对着这件事的上沿，按一刻钟取整，且不越出这一天画着的范围。 */
export function snapTime({ y, top, height, from, span, minutes = 60 }) {
  const at = from + Math.min(1, Math.max(0, (y - top) / Math.max(1, height))) * span;
  return Math.max(from, Math.min(Math.floor(at / QUARTER) * QUARTER, from + span - Math.min(minutes * 60000, span)));
}

export function createCalendarDrag({ hosts, minutesOf = () => 60, onDrop, doc = document, win = window }) {
  let press = null; let drag = null;
  const targetAt = (x, y) => {
    const hit = doc.elementFromPoint(x, y);
    if (!hit || !hosts.some(host => host.contains(hit))) return null;
    const desk = hit.closest('.is-desk');
    if (desk) return { el: desk, desk: true };
    const cell = hit.closest('[data-drop-day]');
    if (cell) return { el: cell, day: cell.dataset.dropDay, slot: cell.dataset.dropSlot || null };
    const column = hit.closest('.cal-day');
    if (!column) return null;
    const rect = column.getBoundingClientRect();
    const from = Number(column.dataset.dayTop); const span = Number(column.dataset.daySpan);
    const at = snapTime({ y: y - drag.grip, top: rect.top, height: rect.height, from, span, minutes: drag.minutes });
    return { el: column, at, from, span };
  };
  const clear = () => { drag?.target?.el.classList.remove('is-drop'); drag?.mark.remove(); };
  function begin(x, y) {
    const { source, ref } = press;
    const rect = source.getBoundingClientRect();
    const ghost = doc.createElement('div');
    ghost.className = 'drag-ghost'; ghost.setAttribute('aria-hidden', 'true'); ghost.textContent = source.dataset.dragTitle || source.textContent.trim();
    const mark = doc.createElement('div'); mark.className = 'drop-mark'; mark.setAttribute('aria-hidden', 'true');
    doc.body.append(ghost);
    // 时间轴上原有的块，抓在哪儿就从哪儿算；别处拖来的，光标就是开始时刻
    drag = { ref, source, pointer: press.pointer, ghost, mark, minutes: minutesOf(ref), grip: source.classList.contains('cal-block') ? press.y - rect.top : 0, target: null, x, y, scroll: 0 };
    source.classList.add('is-lifted'); doc.documentElement.classList.add('is-dragging');
    move(x, y);
    const roll = () => {
      if (!drag) return;
      const edge = 70; const step = drag.y < edge ? (drag.y - edge) / 6 : drag.y > win.innerHeight - edge ? (drag.y - win.innerHeight + edge) / 6 : 0;
      if (step) { win.scrollBy(0, step); move(drag.x, drag.y); }
      drag.scroll = win.requestAnimationFrame(roll);
    };
    drag.scroll = win.requestAnimationFrame(roll);
  }
  function move(x, y) {
    drag.x = x; drag.y = y;
    drag.ghost.style.transform = `translate(${x + 12}px, ${y + 10}px)`;
    const target = targetAt(x, y);
    if (drag.target?.el !== target?.el) { clear(); target?.el.classList.add('is-drop'); }
    drag.target = target;
    if (target?.at !== undefined) {
      drag.mark.style.cssText = `top:${((target.at - target.from) / target.span * 100).toFixed(3)}%;height:${(drag.minutes * 60000 / target.span * 100).toFixed(3)}%`;
      drag.mark.textContent = `${clock(target.at)}–${clock(target.at + drag.minutes * 60000)}`;
      if (drag.mark.parentElement !== target.el) target.el.append(drag.mark);
    } else drag.mark.remove();
  }
  function finish(drop) {
    win.clearTimeout(press?.timer); press = null;
    if (!drag) return;
    const { ref, target, source, ghost, scroll } = drag;
    win.cancelAnimationFrame(scroll); clear(); ghost.remove(); source.classList.remove('is-lifted'); doc.documentElement.classList.remove('is-dragging');
    drag = null;
    // 松手后浏览器还会补一次点击，别让它把刚拖的东西又打开
    const swallow = event => { event.stopPropagation(); event.preventDefault(); };
    win.addEventListener('click', swallow, { capture: true, once: true }); win.setTimeout(() => win.removeEventListener('click', swallow, { capture: true }), 60);
    if (drop && target) onDrop(ref, target.desk ? { desk: true } : target.at !== undefined ? { at: target.at } : { day: target.day, slot: target.slot });
  }
  for (const host of hosts) host.addEventListener('pointerdown', event => {
    const source = event.target.closest?.('[data-drag]');
    if (!source || drag || event.button || event.target.closest('input, select, textarea')) return;
    press = { source, pointer: event.pointerId, ref: source.dataset.drag, x: event.clientX, y: event.clientY, touch: event.pointerType !== 'mouse', timer: 0 };
    if (press.touch) press.timer = win.setTimeout(() => { if (press && !drag) begin(press.x, press.y); }, 380);
  });
  const mine = event => event.pointerId === (drag || press)?.pointer; // 只认按下去的那根手指或那只鼠标
  doc.addEventListener('pointermove', event => {
    if (!mine(event)) return;
    if (drag) { move(event.clientX, event.clientY); return; }
    if (!press) return;
    const far = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (press.touch) { if (far > 9) { win.clearTimeout(press.timer); press = null; } } else if (far > 6) begin(event.clientX, event.clientY);
  });
  // 以松手那一刻的位置为准，不用上一次移动时的
  doc.addEventListener('pointerup', event => { if (!mine(event)) return; if (drag) move(event.clientX, event.clientY); finish(true); });
  doc.addEventListener('pointercancel', event => { if (mine(event)) finish(false); });
  doc.addEventListener('touchmove', event => { if (drag) event.preventDefault(); }, { passive: false });
  doc.addEventListener('dragstart', event => { if (event.target.closest?.('[data-drag]')) event.preventDefault(); });
  doc.addEventListener('keydown', event => { if (event.key === 'Escape' && drag) { event.preventDefault(); finish(false); } });
  return { active: () => Boolean(drag) };
}

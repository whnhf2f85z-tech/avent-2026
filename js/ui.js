// Tiny DOM helpers.

/** el('button', { class: 'x', onclick: fn }, 'text', childNode, …) */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

let toastTimer = null;
export function toast(message, ms = 3500) {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.classList.add('toast--show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('toast--show'), ms);
}

export const pad2 = (n) => String(n).padStart(2, '0');

const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const weekdayName = (year, month, day) => WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];

/** 754000 → "12:34" (mm:ss), or "1:02:03" with hours. */
export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

/** Title with an italic flourish: *word* marks it explicitly, otherwise the last word is italic. */
export function titleNodes(title) {
  const text = String(title ?? '');
  if (/\*[^*]+\*/.test(text)) {
    return text.split(/(\*[^*]+\*)/).filter(Boolean)
      .map((part) => (part.startsWith('*') ? el('em', {}, part.slice(1, -1)) : part));
  }
  const i = text.trimEnd().lastIndexOf(' ');
  return i < 0 ? [el('em', {}, text)] : [text.slice(0, i + 1), el('em', {}, text.slice(i + 1))];
}
export const plainTitle = (title) => String(title ?? '').replace(/\*/g, '');

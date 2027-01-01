// A tiny formatter: **bold**, *italic*, `code`, ```code blocks``` and links.
// It returns plain data, never HTML, so message text cannot inject markup.
const RULES = [
  ['pre', /```\n?([\s\S]+?)```/],
  ['code', /`([^`\n]+)`/],
  ['link', /(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,:;!?)\]*_])/],
  ['b', /\*\*(?=\S)([\s\S]*?\S)\*\*/],
  ['i', /(?<![\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/],
];

export function parse(text) {
  let best;
  for (const [type, rule] of RULES) {
    const m = rule.exec(text);
    if (m && (!best || m.index < best.m.index)) best = { type, m };
  }
  if (!best) return text ? [{ type: 'text', value: text }] : [];
  const { type, m } = best;
  const inner = type === 'b' || type === 'i' ? { children: parse(m[1]) } : { value: m[1] };
  return [...parse(text.slice(0, m.index)), { type, ...inner }, ...parse(text.slice(m.index + m[0].length))];
}

export const links = (nodes) => nodes.flatMap((n) => n.type === 'link' ? [n.value] : links(n.children || []));

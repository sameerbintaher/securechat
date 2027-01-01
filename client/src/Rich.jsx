import { parse, links } from '../../shared/format.js';

const draw = (nodes) => nodes.map((n, i) => {
  if (n.type === 'text') return n.value;
  if (n.type === 'b') return <strong key={i}>{draw(n.children)}</strong>;
  if (n.type === 'i') return <em key={i}>{draw(n.children)}</em>;
  if (n.type === 'code') return <code key={i}>{n.value}</code>;
  if (n.type === 'pre') return <pre key={i}>{n.value}</pre>;
  return <a key={i} href={n.value} target="_blank" rel="noopener noreferrer">{n.value}</a>;
});

// The preview is built from the address alone. Fetching the page would reveal the link to a server.
function Preview({ href }) {
  let url;
  try { url = new URL(href); } catch { return null; }
  return <a className="preview" href={href} target="_blank" rel="noopener noreferrer">
    <b>{url.hostname.replace(/^www\./, '')}</b><small>{url.pathname === '/' ? 'Link' : url.pathname}</small>
  </a>;
}

export default function Rich({ text }) {
  const nodes = parse(text);
  const first = links(nodes)[0];
  return <>{draw(nodes)}{first && <Preview href={first} />}</>;
}

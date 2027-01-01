// Edits, reactions and pins travel as ordinary encrypted messages, so the server cannot tell them apart.
// This folds them into the messages they refer to.
export const isControl = (body) => typeof body?.type === 'string';

export function buildThread(events, now = Date.now()) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  const byId = new Map();
  for (const m of sorted) {
    if (isControl(m.body) || (m.body.ttl && now >= m.ts + m.body.ttl * 1000)) continue;
    byId.set(m.id, { ...m, reactions: {}, pinned: false, edits: [] });
  }
  for (const c of sorted) {
    const target = isControl(c.body) && byId.get(c.body.target);
    if (!target) continue;
    const { type } = c.body;
    // Only the author can change the words. The signature on each message proves who sent it.
    if (type === 'edit' && c.from === target.from && typeof target.body.text === 'string') {
      target.body = { ...target.body, text: String(c.body.text) };
      target.edits.push(c.id);
    } else if (type === 'react') {
      if (c.body.emoji) target.reactions[c.from] = String(c.body.emoji).slice(0, 8);
      else delete target.reactions[c.from];
    } else if (type === 'pin') target.pinned = !!c.body.on;
  }
  return [...byId.values()];
}

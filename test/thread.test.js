import test from 'node:test';
import assert from 'node:assert/strict';
import { buildThread } from '../shared/thread.js';
import { parse, links } from '../shared/format.js';

const m = (id, from, body, ts) => ({ id, from, body, ts });

test('edits, reactions and pins fold into their message; only the author can edit', () => {
  const [a] = buildThread([
    m('1', 'alice', { text: 'helo' }, 1),
    m('2', 'bob', { type: 'edit', target: '1', text: 'forged' }, 2),
    m('3', 'alice', { type: 'edit', target: '1', text: 'hello' }, 3),
    m('4', 'bob', { type: 'react', target: '1', emoji: '👍' }, 4),
    m('5', 'bob', { type: 'pin', target: '1', on: true }, 5),
  ]);
  assert.equal(a.body.text, 'hello');
  assert.deepEqual(a.edits, ['3']);
  assert.deepEqual(a.reactions, { bob: '👍' });
  assert.equal(a.pinned, true);
});

test('disappearing messages drop out once their time is up', () => {
  const list = [m('1', 'alice', { text: 'x', ttl: 30 }, 1000)];
  assert.equal(buildThread(list, 30_000).length, 1);
  assert.equal(buildThread(list, 31_000).length, 0);
});

test('formatting produces data, not HTML', () => {
  const nodes = parse('**bold** *it* `a*b` <img src=x> see https://example.com/a?b=1. javascript:alert(1)');
  assert.deepEqual(nodes.filter((n) => n.type !== 'text').map((n) => n.type), ['b', 'i', 'code', 'link']);
  assert.deepEqual(links(nodes), ['https://example.com/a?b=1']);
  assert.equal(parse('2 * 3 * 4')[0].type, 'text');
});

import assert from 'node:assert/strict';
import { captureSpans } from './captureHighlight.ts';
import { parseTaskCapture } from '../utils/taskCapture.ts';

/** What the input would look like with entities in ‹brackets›. */
const marked = (input: string): string => {
  const title = parseTaskCapture(input).title;
  const spans = captureSpans(input, title);
  return spans.map(s => (s.entity ? `‹${input.slice(s.start, s.end)}›` : input.slice(s.start, s.end))).join('');
};

// ── The compact syntax gets marked, the words a person wrote do not ──
assert.equal(marked('Call dentist p1'), 'Call dentist ‹p1›');
assert.equal(marked('Call dentist #health'), 'Call dentist ‹#health›');
assert.equal(marked('Call dentist @phone'), 'Call dentist ‹@phone›');
assert.equal(marked('Call dentist 30m'), 'Call dentist ‹30m›');

// Adjacent entities merge into one highlight instead of a row of boxes.
assert.equal(marked('Call dentist @phone p1 30m #health'), 'Call dentist ‹@phone p1 30m #health›');

// ── Natural-language dates too, without this file knowing the date grammar ──
assert.equal(marked('Call dentist tomorrow'), 'Call dentist ‹tomorrow›');
assert.equal(marked('Позвонить врачу завтра'), 'Позвонить врачу ‹завтра›');

// ── Plain text stays plain ──
{
  const spans = captureSpans('Call the dentist', parseTaskCapture('Call the dentist').title);
  assert.ok(spans.every(s => !s.entity), 'nothing was recognised, so nothing is marked');
}
assert.deepEqual(captureSpans('', ''), []);
// A line that is nothing but syntax: the parser hands the whole thing back as
// the title, and marking every word would be a wall of colour saying nothing.
{
  const input = 'p1';
  const spans = captureSpans(input, parseTaskCapture(input).title);
  assert.ok(spans.every(s => !s.entity));
}

// ── Offsets address the original string, entities included ──
{
  const input = 'Buy milk #home tomorrow';
  const spans = captureSpans(input, parseTaskCapture(input).title);
  assert.equal(spans.map(s => input.slice(s.start, s.end)).join(''), input.replace(/\s+$/, ''));
  const entity = spans.find(s => s.entity);
  assert.ok(entity && input.slice(entity.start, entity.end).includes('#home'));
}

// A repeated word must not knock the alignment out: "call" appears twice, and
// only the trailing tag is an entity.
assert.equal(marked('call to call back #work'), 'call to call back ‹#work›');

console.log('captureHighlight.test.ts ✓');

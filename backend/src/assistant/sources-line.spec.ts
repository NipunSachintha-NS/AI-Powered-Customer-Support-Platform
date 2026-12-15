import { SourcesLine } from './sources-line.js';

/** Feeds the text in pieces of `size` characters, as a stream would. */
function read(text: string, size: number) {
  const line = new SourcesLine();
  let shown = '';
  for (let i = 0; i < text.length; i += size) {
    shown += line.push(text.slice(i, i + size));
  }
  shown += line.end();
  return { sources: line.sources, shown };
}

describe('SourcesLine', () => {
  it.each([
    ['SOURCES: 1, 3\nWithin 30 days.', [1, 3], 'Within 30 days.'],
    ['SOURCES: none\nSorry.\n\nAsk us.', [], 'Sorry.\n\nAsk us.'],
    ['\nsources: [2]\r\n\r\n14 days.', [2], '14 days.'],
    ['SOURCES: sections 1 and 2\nYes.', [1, 2], 'Yes.'],
    ['SOURCES: 1-3\nYes.', [1, 2, 3], 'Yes.'],
    ['SOURCES: 1 & 4–5\nYes.', [1, 4, 5], 'Yes.'],
    ['SOURCES: N/A\nSorry.', [], 'Sorry.'],
    ['**SOURCES:** 1\nYes.', [1], 'Yes.'],
    ['**SOURCES**: 2\n**Yes.**', [2], '**Yes.**'],
    ['SOURCES: 1\n- Open Billing', [1], '- Open Billing'],
    // The next line starts with a number that isn't a citation
    ['SOURCES: 1\n30 days.', [1], '30 days.'],
    // Not what it was asked for, but still an answer
    ['SOURCES: 1 You have 30 days.', [1], 'You have 30 days.'],
    ['Within 30 days.', [], 'Within 30 days.'],
    ['**Within** 30 days.', [], '**Within** 30 days.'],
    ['Sour milk is fine.', [], 'Sour milk is fine.'],
    ['SOURCES: 1', [1], ''],
    ['', [], ''],
  ])('reads %j in pieces of any size', (text, sources, shown) => {
    for (const size of [1, 2, 5, 1000]) {
      expect(read(text, size)).toEqual({ sources, shown });
    }
  });

  it('shows text as soon as the line is complete', () => {
    const line = new SourcesLine();
    expect(line.push('SOURCES: 1')).toBe('');
    expect(line.push(', 2\nYou ')).toBe('You ');
    expect(line.push('can ')).toBe('can ');
  });

  it('holds nothing back when the line is missing', () => {
    const line = new SourcesLine();
    expect(line.push('So')).toBe('');
    expect(line.push('rry, ')).toBe('Sorry, ');
  });

  it('stops waiting when the answer is on the same line', () => {
    const line = new SourcesLine();
    const text = `SOURCES: 1 ${'word '.repeat(50)}`;
    expect(line.push(text)).toBe('word '.repeat(50));
  });
});

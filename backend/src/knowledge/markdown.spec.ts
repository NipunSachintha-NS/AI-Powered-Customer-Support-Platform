import { excerpt, toPlainText } from './markdown.js';

describe('toPlainText', () => {
  it('keeps the words and drops the Markdown syntax', () => {
    const md = [
      '# Resetting your password',
      '',
      'Go to **Settings** and click _Reset_. See [the guide](https://x.example).',
      '',
      '- Step `one`',
      '1. Step two',
      '> Note: links expire after 1 hour.',
      '![screenshot](a.png)',
      '---',
    ].join('\n');
    expect(toPlainText(md)).toBe(
      [
        'Resetting your password',
        '',
        'Go to Settings and click Reset. See the guide.',
        '',
        'Step one',
        'Step two',
        'Note: links expire after 1 hour.',
      ].join('\n'),
    );
  });

  it('keeps code from fenced blocks', () => {
    expect(toPlainText('```bash\nnpm install\n```')).toBe('npm install');
  });

  it('leaves snake_case and arithmetic alone', () => {
    expect(toPlainText('Set max_retries to 2 * 3')).toBe(
      'Set max_retries to 2 * 3',
    );
  });
});

describe('excerpt', () => {
  it('returns short text on one line, ending headings and list items', () => {
    expect(excerpt('# Title\n\nShort body.')).toBe('Title. Short body.');
    expect(excerpt('## Shipping\n\nWe ship:\n\n- fast\n- free?')).toBe(
      'Shipping. We ship: fast. free?',
    );
  });

  it('joins wrapped lines and code without adding full stops', () => {
    expect(excerpt('We refund within\n14 days.')).toBe(
      'We refund within 14 days.',
    );
    expect(excerpt('Run:\n\n```sh\n# install\nnpm i\n```')).toBe(
      'Run: # install npm i',
    );
    expect(excerpt('Intro.\n\n- - -\n\nMore.')).toBe('Intro. More.');
  });

  it('cuts long text at a word boundary with an ellipsis', () => {
    const text = excerpt('word '.repeat(100), 22);
    expect(text).toBe('word word word word…');
  });
});

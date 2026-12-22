import { describe, expect, it } from 'vitest';
import { injectAfterHeadOpen, injectBeforeBodyClose, injectBeforeHeadClose } from '../htmlInject';
import { renderTemplate } from '../renderTemplate';

const literal = "$& $$ $1 $\x60 $'";
describe('HTML insertion', () => {
  it('keeps attributes, case and replacement symbols', () => {
    const html = '<HEAD lang="ru"></HEAD><body></BODY>';
    expect(injectAfterHeadOpen(html, literal)).toBe(`<HEAD lang="ru">\n${literal}</HEAD><body></BODY>`);
    expect(injectBeforeHeadClose(html, literal)).toBe(`<HEAD lang="ru">${literal}\n</HEAD><body></BODY>`);
    expect(injectBeforeBodyClose(html, literal)).toBe(`<HEAD lang="ru"></HEAD><body>${literal}\n</BODY>`);
  });

  it('does not confuse a header with the document head', () => {
    expect(injectAfterHeadOpen('<header>title</header>', 'A')).toBe('A\n<header>title</header>');
    expect(injectBeforeHeadClose('<head><body>', 'B')).toBe('<head>\nB<body>');
    expect(injectBeforeBodyClose('<body></html>', 'C')).toBe('<body>C\n</html>');
    expect(injectBeforeBodyClose('text', 'D')).toBe('text\nD');
  });

  it('skips closing tags inside bundled code and preserves Unicode offsets', () => {
    const script = '<script>const text = "İ</body></html>"</script>';
    expect(injectBeforeBodyClose(script + '</body></html>', literal))
      .toBe(`${script}${literal}\n</body></html>`);
  });

  it.each([true, false])('never expands placeholders inside user data (preview %s)', preview => {
    const data = JSON.stringify({ title: literal + ' %%QUIZ_SCRIPT%% %%QUIZ_DATA_INJECTION%%' });
    for (const template of [
      '<body><script>%%QUIZ_SCRIPT%%</script></body>',
      '<body><script type="application/json">%%QUIZ_DATA_INJECTION%%</script><script>%%QUIZ_SCRIPT%%</script></body>',
    ]) {
      const html = renderTemplate(template, data, 'const engine = true;', { preview });
      expect(html).toContain(data);
      expect(html.split(preview ? 'type="module"' : 'const engine = true;')).toHaveLength(2);
    }
  });
});

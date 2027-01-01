import { sanitizeBodyHtml } from '../registry';

// Contournements publiés contre sanitize-html ≤ 2.18 : le corps écrit par un club part par mail.
describe('sanitizeBodyHtml — contournements connus', () => {
  it.each([
    ['SMIL values', '<svg><a><animate attributeName="href" values="javascript:alert(1)"/></a></svg>'],
    ['SMIL attributeName', '<svg><animate attributeName="xlink:href:x" to="javascript:alert(1)"></svg>'],
    ['textarea fermé de travers', '<textarea><img src=x onerror=alert(1)></textarea/><img src="https://a.fr/b.png" onerror=alert(2)>'],
    ['noscript', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">'],
    ['fermeture implicite', '<option><noscript><img src=x onerror=alert(1)></option>'],
    ['meta refresh', '<meta http-equiv=refresh content="0;url=javascript:alert(1)">'],
    ['lien javascript coupé', '<a href="java\nscript:alert(1)">x</a>'],
  ])('%s', (_nom, html) => {
    expect(sanitizeBodyHtml(html)).not.toMatch(/javascript|script:|onerror|<(svg|animate|meta|textarea|noscript)/i);
  });
});

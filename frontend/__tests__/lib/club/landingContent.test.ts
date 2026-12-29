import * as C from '../../../lib/club/landingContent';

const allText = (): string => JSON.stringify(C);

describe('le texte de la vitrine', () => {
  it('neuf sections, dans l’ordre voulu', () => {
    expect(C.SHOWCASE.map((s) => s.id)).toEqual([
      'parties', 'tournois', 'niveau', 'ouverture', 'chat', 'fiche', 'site', 'paiement', 'caisse',
    ]);
  });

  it('vend d’abord le logiciel complet, et chaque tuile mène à une vraie section', () => {
    expect(C.HERO.title).toMatch(/un seul logiciel/i);
    expect(C.HERO.body).toMatch(/parties.*tournois.*caisse/);
    const ids = C.SHOWCASE.map((s) => `#${s.id}`);
    C.MANAGES.items.forEach((i) => { if (i.href) expect(ids).toContain(i.href); });
  });

  it('chaque section a une scène, un titre, un texte et un média', () => {
    C.SHOWCASE.forEach((s) => {
      expect(s.scene.length).toBeGreaterThan(20);
      expect(s.title.length).toBeGreaterThan(5);
      expect(s.body.length).toBeGreaterThan(60);
      expect(s.media.alt.length).toBeGreaterThan(10);
    });
  });

  // Les tics qui trahissent un texte généré. Une retouche qui en réintroduit un fait rougir ici.
  it.each([
    /—/, /révolutionn/i, /innovant/i, /en quelques clics/i, /tout-en-un/i, /booste/i,
    /simplifiez-vous/i, /n'attendez plus/i, /game.?changer/i, /incontournable/i,
  ])('aucune occurrence de %s', (re) => {
    expect(allText()).not.toMatch(re);
  });

  it('ni ADOC ni Ten’Up (décision d’Emil du 2026-08-24)', () => {
    expect(allText()).not.toMatch(/ADOC|Ten.?Up/i);
  });

  it('aucune affirmation connue pour fausse', () => {
    expect(allText()).not.toMatch(/Hébergé en France/i);
    expect(allText()).not.toMatch(/notifi\w+ (?:de|à) l'ouverture/i);
  });

  // Rien n'est branché : la page propose de s'adapter, elle ne vend pas une fonction livrée.
  it('club autonome : dit que le raccordement n’est pas encore en service', () => {
    expect(C.AUTONOMY.note).toMatch(/pas encore en service/);
    expect(C.FAQ_ITEMS.find((q) => q.id === 'autonome')!.answer).toMatch(/pas encore en service/);
    expect(JSON.stringify(C.MANAGES)).not.toMatch(/serrure|badge|éclairage/i);
  });

  it('aucun prix écrit en dur : ils viennent de platformTiers', () => {
    expect(allText()).not.toMatch(/\d+\s?€\s?HT/);
  });

  it('le tennis est nommé dans le bandeau des sports', () => {
    expect(C.SPORTS_BAND.title + C.SPORTS_BAND.body).toMatch(/tennis/i);
  });
});

describe('les tarifs de la vitrine', () => {
  it('dit les deux cas : 0 € au comptoir, 100 % du prix en ligne avec le frais joueur', () => {
    expect(C.PRICING_CASES.map((c) => c.big)).toEqual(['0 €', '100 %']);
    expect(C.PRICING_CASES[1].text).toMatch(/0,10 € par place/);
  });
  // Les clubs pilotes sont annoncés (2026-12-27), mais sans offre ni tarif à part.
  it('dit franchement que Palova est en bêta et cherche des clubs pilotes', () => {
    expect(C.HERO.beta).toMatch(/bêta.*clubs pilotes/);
    expect(C.PILOT.intro).toMatch(/bêta.*clubs pilotes/);
  });
  it('parle en « nous », jamais en « je »', () => {
    expect(C.PILOT.intro).not.toMatch(/\bje\b/i);
  });
  it('aucune offre fondateur ni gratuité limitée dans le temps', () => {
    expect(allText()).not.toMatch(/fondateur|12 mois|tarif réduit|aucune commission/i);
  });
});

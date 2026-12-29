import { buildPosterView, renderPosterSvg, PosterInput } from '../matchCardPoster';

const base: PosterInput = {
  clubName: 'Padel Arena Paris',
  accentColor: '#096aca',
  domain: 'demo.palova.fr',
  timezone: 'Europe/Paris',
  hasLogo: false,
  dto: {
    resourceName: 'Terrain 1',
    sport: { key: 'padel', name: 'Padel' },
    startTime: '2026-08-19T18:00:00.000Z',
    endTime: '2026-08-19T19:30:00.000Z',
    maxPlayers: 4,
    spotsLeft: 2,
    full: false,
    pricePerPlayer: '6.25',
    targetLevelMin: 4,
    targetLevelMax: 5.5,
    competitive: true,
    gender: null,
    levelSystemEnabled: true,
    players: [
      { userId: 'u1', firstName: 'Hugo', lastName: 'Durand', avatarUrl: null, level: { level: 5.2 }, team: 1, slot: 0 },
      { userId: 'u2', firstName: 'Louis', lastName: 'Robert', avatarUrl: null, level: { level: 4.6 }, team: 2, slot: 0 },
    ],
  },
  now: new Date('2026-08-18T10:00:00.000Z'),
};

describe('buildPosterView — le héros', () => {
  it('des places libres : « IL RESTE » / « 2 PLACES »', () => {
    const v = buildPosterView(base);
    expect(v.heroTop).toBe('IL RESTE');
    expect(v.heroMain).toBe('2 PLACES');
    expect(v.urgent).toBe(false);
  });

  it('la dernière place est urgente et au singulier', () => {
    const v = buildPosterView({ ...base, dto: { ...base.dto, spotsLeft: 1 } });
    expect(v.heroMain).toBe('1 PLACE');
    expect(v.urgent).toBe(true);
  });

  it('partie pleine : « COMPLET », sans sur-titre', () => {
    const v = buildPosterView({ ...base, dto: { ...base.dto, spotsLeft: 0, full: true } });
    expect(v.heroTop).toBeNull();
    expect(v.heroMain).toBe('COMPLET');
  });

  // Une partie passée se partage encore (on raconte sa partie) : la carte doit rester juste.
  it('partie déjà jouée : « PARTIE JOUÉE », même s’il restait des places', () => {
    const v = buildPosterView({ ...base, now: new Date('2026-08-20T10:00:00.000Z') });
    expect(v.heroMain).toBe('PARTIE JOUÉE');
    expect(v.heroTop).toBeNull();
    expect(v.urgent).toBe(false);
  });
});

describe('buildPosterView — les pastilles', () => {
  // ⚠️ Le terrain n'est PAS une pastille : posé en bout de rangée, il tombait sous le panneau
  // des horaires et se faisait couper par la garde anti-chevauchement (constaté au rendu).
  // Il vit dans la ligne d'identité, « Padel Arena Paris · Terrain 1 ».
  it('niveau et prix', () => {
    expect(buildPosterView(base).chips).toEqual(['Niveau 4 → 5,5', '6,25 € par joueur']);
    expect(buildPosterView(base).courtName).toBe('Terrain 1');
  });

  // « Tous niveaux » est une information : le lecteur apprend qu'il peut venir quel que soit son
  // niveau. Sans elle, une partie sans fourchette n'avait qu'une pastille de prix.
  it('partie sans fourchette : « Tous niveaux »', () => {
    const v = buildPosterView({ ...base, dto: { ...base.dto, targetLevelMin: null, targetLevelMax: null } });
    expect(v.chips).toEqual(['Tous niveaux', '6,25 € par joueur']);
  });

  it('club sans classement : aucune pastille de niveau, le genre reste', () => {
    const v = buildPosterView({
      ...base,
      dto: { ...base.dto, levelSystemEnabled: false, gender: 'WOMEN' },
    });
    expect(v.chips).toEqual(['6,25 € par joueur', 'Féminine']);
  });

  it('club sans classement : aucun niveau de joueur non plus', () => {
    const v = buildPosterView({ ...base, dto: { ...base.dto, levelSystemEnabled: false } });
    expect(v.slots.every((s) => s.level === null)).toBe(true);
  });

  // Le DTO d'une partie gratuite (ou une base ancienne) n'a pas de prix : pas de pastille vide.
  it('prix absent ou nul → pas de pastille de prix', () => {
    expect(buildPosterView({ ...base, dto: { ...base.dto, pricePerPlayer: undefined } }).chips)
      .toEqual(['Niveau 4 → 5,5']);
    expect(buildPosterView({ ...base, dto: { ...base.dto, pricePerPlayer: '0' } }).chips)
      .toEqual(['Niveau 4 → 5,5']);
  });

  it('une amicale se dit', () => {
    expect(buildPosterView({ ...base, dto: { ...base.dto, competitive: false } }).chips).toContain('Amicale');
  });
});

describe('buildPosterView — les places', () => {
  it('une place par joueur attendu, les libres après ceux qui jouent', () => {
    const v = buildPosterView(base);
    expect(v.slots).toHaveLength(4);
    expect(v.slots.map((s) => s.name)).toEqual(['Hugo D.', 'Louis R.', null, null]);
    expect(v.slots[0].initials).toBe('HD');
    expect(v.slots[0].level).toBe('5,2');
  });

  it('le simple (2 joueurs) rend deux places', () => {
    const v = buildPosterView({
      ...base,
      dto: { ...base.dto, maxPlayers: 2, spotsLeft: 1, players: [base.dto.players[0]] },
    });
    expect(v.slots).toHaveLength(2);
  });
});

describe('buildPosterView — l’identité', () => {
  it('sans logo : pastille d’initiales du club', () => {
    expect(buildPosterView(base).logoInitials).toBe('PA');
  });

  it('la date et l’heure sont dans le fuseau du club', () => {
    const v = buildPosterView(base);
    expect(v.dateLabel).toBe('MERCREDI 19 AOÛT');
    expect(v.timeLabel).toBe('20h00 → 21h30');
  });
});

describe('renderPosterSvg', () => {
  it('produit un SVG 1200×630 qui porte le héros et le club', () => {
    const svg = renderPosterSvg(buildPosterView(base));
    expect(svg.startsWith('<svg width="1200" height="630"')).toBe(true);
    expect(svg).toContain('2 PLACES');
    expect(svg).toContain('Padel Arena Paris');
  });

  // Une apostrophe ou un « & » dans un nom de club ne doit pas casser le document.
  it('échappe le texte', () => {
    const svg = renderPosterSvg(buildPosterView({ ...base, clubName: 'Padel & Co <Paris>' }));
    expect(svg).toContain('Padel &amp; Co &lt;Paris&gt;');
    expect(svg).not.toContain('<Paris>');
  });

  it('un logo fourni remplace la pastille d’initiales', () => {
    const avec = renderPosterSvg(buildPosterView({ ...base, hasLogo: true }), 'data:image/png;base64,AAAA');
    expect(avec).toContain('<image');
    expect(avec).toContain('data:image/png;base64,AAAA');
    expect(renderPosterSvg(buildPosterView(base))).not.toContain('<image');
  });
});

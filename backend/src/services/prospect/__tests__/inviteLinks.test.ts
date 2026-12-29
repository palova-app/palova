describe('inviteLinks', () => {
  const OLD = process.env;
  beforeEach(() => { jest.resetModules(); process.env = { ...OLD }; });
  afterAll(() => { process.env = OLD; });

  it('compose les deux liens codés sur le domaine canonique', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr,palova.app';
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX')).toEqual({
      platformUrl: 'https://palova.fr/?c=K7M2QX',
      demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
    });
  });

  it('en local, http et le port 3000', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = '';
    delete process.env.FRONTEND_ROOT_DOMAIN;
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX')).toEqual({
      platformUrl: 'http://localhost:3000/?c=K7M2QX',
      demoUrl: 'http://demo.localhost:3000/?c=K7M2QX',
    });
  });

  it('le lien démo vise bien le sous-domaine demo', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('AAAAAA').demoUrl.startsWith('https://demo.')).toBe(true);
  });

  it('pointe sur la démo PRÉPARÉE quand le prospect en a une', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX', 'demo-padel-du-lac').demoUrl)
      .toBe('https://demo-padel-du-lac.palova.fr/?c=K7M2QX');
  });

  it('retombe sur la démo générique quand aucune n’est préparée', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX', null).demoUrl).toBe('https://demo.palova.fr/?c=K7M2QX');
  });

  it('laisse le lien plateforme inchangé', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = 'palova.fr';
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX', 'demo-padel-du-lac').platformUrl)
      .toBe(inviteLinks('K7M2QX').platformUrl);
  });

  it('en local, la démo préparée prend aussi son sous-domaine', async () => {
    process.env.FRONTEND_ROOT_DOMAINS = '';
    delete process.env.FRONTEND_ROOT_DOMAIN;
    const { inviteLinks } = await import('../inviteLinks');
    expect(inviteLinks('K7M2QX', 'demo-padel-du-lac').demoUrl)
      .toBe('http://demo-padel-du-lac.localhost:3000/?c=K7M2QX');
  });
});

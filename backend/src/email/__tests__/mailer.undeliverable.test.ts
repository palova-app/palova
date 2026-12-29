const mockSend = jest.fn().mockResolvedValue(undefined);

jest.mock('nodemailer', () => {
  const createTransport = () => ({ sendMail: (...args: unknown[]) => mockSend(...args) });
  return { __esModule: true, default: { createTransport }, createTransport };
});

// ⚠️ INVARIANT : aucun envoi vers une boîte qu'on sait inexistante.
// L'écosystème de démonstration peuple la VRAIE base de centaines de comptes
// `@demo.palova.fr` inscrits à des animations : le job de rappels leur écrivait par salves
// (constaté le 2026-08-08), le domaine n'a pas de MX, et chaque envoi finissait en
// « Delivery Delayed » puis en rebond — abîmant la réputation du domaine qui délivre les
// VRAIS codes de validation.
describe('mailer — destinataires injoignables', () => {
  const OLD = process.env;

  beforeEach(() => {
    jest.resetModules();
    mockSend.mockClear();
    process.env = { ...OLD, SMTP_HOST: 'smtp.resend.com' };
  });
  afterAll(() => { process.env = OLD; });

  async function load() {
    return import('../mailer');
  }

  it('écrit normalement à une vraie adresse', async () => {
    const { sendMail } = await load();
    await sendMail({ to: 'joueur@gmail.com', subject: 'S', text: 'T' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0]).toMatchObject({ to: 'joueur@gmail.com' });
  });

  it('ne tente jamais un compte de démonstration', async () => {
    const { sendMail } = await load();
    await sendMail({ to: 'lucas.martin.00@demo.palova.fr', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('bloque aussi un sous-domaine de démonstration, quelle que soit la casse', async () => {
    const { sendMail } = await load();
    await sendMail({ to: 'A.B@Lyon.Demo.Palova.FR', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('sur une liste mixte, garde les vrais destinataires et retire les autres', async () => {
    const { sendMail } = await load();
    await sendMail({ to: ['vrai@club.fr', 'jade.thomas.01@demo.palova.fr'], subject: 'S', text: 'T' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0]).toMatchObject({ to: ['vrai@club.fr'] });
  });

  it('ne délivre ni code de validation ni réinitialisation à un compte de démonstration', async () => {
    const { sendVerificationEmail, sendPasswordResetEmail } = await load();
    await sendVerificationEmail('lucas.martin.00@demo.palova.fr', '123456');
    await sendPasswordResetEmail('lucas.martin.00@demo.palova.fr', '123456');
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('EMAIL_BLOCKED_DOMAINS ajoute des domaines à la liste', async () => {
    process.env.EMAIL_BLOCKED_DOMAINS = 'exemple.test, autre.invalid';
    const { sendMail } = await load();
    await sendMail({ to: 'x@exemple.test', subject: 'S', text: 'T' });
    await sendMail({ to: 'y@autre.invalid', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
    await sendMail({ to: 'z@club.fr', subject: 'S', text: 'T' });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  // Un réglage d'environnement ne doit pas pouvoir rouvrir la vanne sans que personne ne le voie.
  it('EMAIL_BLOCKED_DOMAINS ne peut pas dé-bloquer le domaine de démonstration', async () => {
    process.env.EMAIL_BLOCKED_DOMAINS = 'exemple.test';
    const { sendMail } = await load();
    await sendMail({ to: 'lucas.martin.00@demo.palova.fr', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
  });

// ⚠️ Membres importés SANS adresse email (fichier ADOC d'un club) : ils portent une adresse de
// remplacement sur `no-mail.palova.fr`. C'est CE filtre, au transport, qui garantit qu'aucune
// surface ne leur écrira — ni un rappel de réservation, ni une diffusion, ni plus tard.
describe('mailer — membres sans adresse (no-mail.palova.fr)', () => {
  it('n’écrit jamais à une adresse de remplacement', async () => {
    const { sendMail, isUndeliverable } = await load();
    expect(isUndeliverable('membre-abc@no-mail.palova.fr')).toBe(true);
    await sendMail({ to: 'membre-abc@no-mail.palova.fr', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('les retire d’un envoi groupé sans bloquer les vrais destinataires', async () => {
    const { sendMail } = await load();
    await sendMail({ to: ['membre-abc@no-mail.palova.fr', 'vrai@club.fr'], subject: 'S', text: 'T' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].to).toEqual(['vrai@club.fr']);
  });

  it('EMAIL_BLOCKED_DOMAINS ne peut pas dé-bloquer no-mail.palova.fr', async () => {
    process.env.EMAIL_BLOCKED_DOMAINS = 'exemple.test';
    const { sendMail } = await load();
    await sendMail({ to: 'membre-abc@no-mail.palova.fr', subject: 'S', text: 'T' });
    expect(mockSend).not.toHaveBeenCalled();
  });
});
});

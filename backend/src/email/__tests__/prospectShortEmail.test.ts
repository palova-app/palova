import {
  FACEBOOK_URL, INSTAGRAM_URL, LINKEDIN_URL, buildProspectEmail, clubsPageUrl,
} from '../templates/prospectEmail';
import { buildProspectShortEmail } from '../templates/prospectShortEmail';

const input = {
  clubName: 'Padel Altitude',
  platformUrl: 'https://palova.fr/?c=K7M2QX',
  demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
  unsubscribeUrl: 'https://api.palova.fr/api/invite/stop?token=abc.def',
};

describe('buildProspectShortEmail', () => {
  // ⚠️ RAISON D'ÊTRE de cette lettre : ne présenter aucune des marques que Gmail lit comme du
  // marketing. Un HTML « léger » resterait un message mis en page, donc le signal qu'on retire.
  it('ne porte aucun HTML', () => {
    const mail = buildProspectShortEmail(input);
    expect(mail.html).toBe('');
    expect(mail.text).not.toContain('<');
  });

  // ⚠️ Le test ne fait varier QUE la forme : même objet, sinon un écart de résultat ne dirait
  // plus lequel des deux a joué.
  it('porte exactement le même objet que la lettre longue', () => {
    expect(buildProspectShortEmail(input).subject).toBe(buildProspectEmail(input).subject);
  });

  // ⚠️ La garde porte sur le CORPS, pas sur le total : le pied (prix, identification LCEN,
  // désinscription) pèse ~85 mots incompressibles, et les compter reviendrait à mesurer surtout
  // ce qu'on n'a pas le droit de couper. La borne sur le total reste, plus lâche, pour empêcher
  // la « courte » de redevenir longue par accumulation.
  it('son corps fait moitié moins que celui de la lettre longue', () => {
    const mots = (t: string) => t.split(/\s+/).filter(Boolean).length;
    const corps = (t: string) => mots(t.slice(0, t.indexOf('sans abonnement ni engagement')));
    const court = buildProspectShortEmail(input).text;
    const long = buildProspectEmail(input).text;
    // ⚠️ 0,55 et non 0,5 depuis le 2026-09-24 : le lien /pour-les-clubs (demande d'Emil) ajoute
    // une ligne aux deux corps, ce qui pèse proportionnellement plus sur la courte.
    expect(corps(court)).toBeLessThan(corps(long) * 0.55);
    // 250 depuis le 2026-12-04 : la phrase « parmi les premiers », commune aux trois lettres.
    // 255 depuis le 2026-12-07 : Palova parle en « nous » (« nous nous en occupons » au lieu de
    // « je m'en occupe »), deux mots de plus sans rien ajouter au fond.
    expect(mots(court)).toBeLessThanOrEqual(255);
  });

  // ⚠️ Décision d'Emil, redite le 2026-09-19 : le corps parle du logiciel, le nom n'arrive qu'à
  // la signature. Même garde que sur la lettre longue.
  it('met le logiciel en avant, l’expéditeur seulement en signature', () => {
    const { text } = buildProspectShortEmail(input);
    // ⚠️ Signée de la MARQUE depuis le 2026-09-22 : aucune identité de personne dans la lettre.
    const signature = text.lastIndexOf('\nPalova\n');
    expect(signature).toBeGreaterThan(0);
    expect(text).not.toContain('Norvilr');
    expect(text).not.toMatch(/\bEmil\b/);
    expect(text).not.toMatch(/fondateur de Palova/);
    expect(text.slice(0, 200)).toContain('Palova est le logiciel de votre club');
  });

  // ⚠️ Jusqu'au 2026-09-24, UN SEUL lien d'action (la démo). Emil a demandé d'y ajouter la page
  // /pour-les-clubs Facebook, LinkedIn et Instagram : la liste est désormais FERMÉE à ces six-là, pour
  // qu'un septième lien ne s'y glisse pas sans décision. Le lien de désinscription est obligatoire.
  it('ne porte que la démo, la page clubs, les trois réseaux et la désinscription', () => {
    const { text } = buildProspectShortEmail(input);
    expect(text).toContain(input.demoUrl);
    expect(text).toContain(input.unsubscribeUrl);
    expect(text).not.toContain(input.platformUrl);
    const liens = text.match(/https?:\/\/\S+/g) ?? [];
    expect(liens).toEqual([
      input.demoUrl,
      clubsPageUrl(input.platformUrl),
      FACEBOOK_URL,
      LINKEDIN_URL,
      INSTAGRAM_URL,
      input.unsubscribeUrl,
    ]);
  });

  // Obligations LCEN : identifier l'expéditeur et offrir une sortie. Elles ne se raccourcissent pas.
  it('identifie l’éditeur et offre une porte de sortie', () => {
    const { text } = buildProspectShortEmail(input);
    expect(text).toContain('Exemple Studio');
    expect(text).toContain('123 456 789 00014');
    expect(text).toContain('Pour ne plus rien recevoir');
    expect(text).toContain('contact@palova.fr');
  });

  it('propose la démonstration au nom du club et n’oublie aucun gabarit', () => {
    const { text } = buildProspectShortEmail({ ...input, clubName: 'Tennis Club de Bourges' });
    expect(text).toContain('aux couleurs de Tennis Club de Bourges');
    expect(text).not.toContain('{{');
    expect(text).not.toContain('[Club]');
  });

  it('annonce la gratuité pour le club, comme la lettre longue', () => {
    expect(buildProspectShortEmail(input).text).toContain('Palova est gratuit pour votre club, sans abonnement ni engagement');
  });

  it('dit « 0 € par mois », comme l’objet et la lettre longue', () => {
    const { text } = buildProspectShortEmail(input);
    expect(text).toContain('0 € par mois pour votre club');
    expect(text).toContain('Au comptoir, rien de plus');
    expect(text).not.toContain('Palova est gratuit pour votre club :');
  });

  it('ne ponctue pas au tiret cadratin', () => {
    expect((buildProspectShortEmail(input).text.match(/—/g) ?? []).length).toBe(0);
  });

  it('lève l’objection « j’ai déjà un logiciel » et laisse la sortie ouverte', () => {
    const { text } = buildProspectShortEmail(input);
    expect(text).toContain('Vous avez déjà un logiciel ?');
    expect(text).toContain('plus tard');
  });
});

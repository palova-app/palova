import { buildProspectFollowUpEmail } from '../templates/prospectFollowUpEmail';
import { buildProspectEmail } from '../templates/prospectEmail';

const input = {
  clubName: 'Padel Altitude',
  platformUrl: 'https://palova.fr/?c=K7M2QX',
  demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
  unsubscribeUrl: 'https://api.palova.fr/api/invite/stop?token=abc.def',
};

describe('buildProspectFollowUpEmail', () => {
  // ⚠️ Le nom du club EN TÊTE, et plus de question (« Je vous prépare une démo, X ? », jusqu'au
  // 2026-09-12) : un téléphone coupe vers 35 caractères, et une question dans un objet est la
  // signature d'un envoi de masse. C'est le seul objet des deux lettres qui porte le nom du club —
  // la première l'a perdu justement parce qu'il tombait après la coupe.
  it('le sujet ouvre sur le nom du club, sans question', () => {
    const { subject } = buildProspectFollowUpEmail(input);
    expect(subject).toBe('Padel Altitude dans Palova');
    expect(subject.startsWith('Padel Altitude')).toBe(true);
    expect(subject).not.toContain('?');
  });

  // ⚠️ Une relance courte est le but, pas un effet de bord : c'est ce qui la fait lire et
  // répondre. Si elle se remet à grossir, ce test le dit.
  // ⚠️ Le seuil était RELATIF (« moins du tiers de la première lettre ») jusqu'au 2026-09-12 :
  // devenu sans objet le jour où la lettre d'ouverture est passée de 690 à ~160 mots, et surtout
  // dangereux — une garde relative récompense une lettre d'ouverture longue, l'inverse de ce
  // qu'on veut. Plafond ABSOLU, donc, et le texte reste borné par la lettre d'ouverture : une
  // relance plus longue que la lettre qu'elle rappelle n'aurait aucun sens.
  it('reste courte à lire, et ne dépasse pas la lettre d’ouverture', () => {
    const first = buildProspectEmail(input);
    const follow = buildProspectFollowUpEmail(input);
    expect(follow.text.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(240);
    expect(follow.text.length).toBeLessThanOrEqual(first.text.length);
    expect(follow.html.length).toBeLessThan(11000);
  });

  // ⚠️ Un mail n'est pas une page web : ni webfont, ni image distante (Gmail et Outlook les
  // bloquent par défaut, et une lettre à trous ne se rattrape pas). Toute la mise en forme
  // tient donc en tables, bordures et aplats — cette garde vaut pour toute retouche future.
  it('n’embarque aucune image distante ni webfont', () => {
    const { html } = buildProspectFollowUpEmail(input);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('fonts.googleapis');
    expect(html).not.toContain('@font-face');
  });

  it('porte l’en-tête de marque et la proposition en évidence', () => {
    const { html } = buildProspectFollowUpEmail(input);
    // Filet d'accent + nom de l'expéditeur : on sait de qui vient le mail avant de le lire.
    expect(html).toContain('linear-gradient(90deg,#4c86d6 0%,#8fb8ea 100%)');
    expect(html).toMatch(/letter-spacing:2px[^>]*>Palova|>Palova<\/div>/);
    // La seule chose demandée est encadrée, pas noyée dans un paragraphe.
    expect(html).toContain('border-left:3px solid');
    expect(html).toContain('aux couleurs de Padel Altitude');
  });

  // ⚠️ Elle RAPPELLE les fonctions de la première lettre (Emil, 2026-09-12) : sur 230 envois,
  // 2 visites réellement humaines — la plupart n'ont jamais lu la première.
  // ⚠️ Mais en UNE PHRASE, jamais en liste : la lettre d'ouverture porte déjà cinq puces, les
  // répéter sous la même forme ferait de la relance un doublon qu'on jette sans lire.
  it('rappelle les fonctions en une phrase, sans liste à puces', () => {
    const mail = buildProspectFollowUpEmail(input);
    for (const mot of ['parties ouvertes', 'niveau', 'chat', 'alertes', 'sans rafraîchir']) {
      expect(mail.text).toContain(mot);
    }
    // Aucune ligne de liste dans le corps, et aucune puce dans le balisage.
    expect(mail.text).not.toMatch(/^- /m);
    expect(mail.html).not.toContain('&bull;');
  });

  it('offre un bouton d’action pointant sur le mail pré-rempli', () => {
    const { html } = buildProspectFollowUpEmail(input);
    expect(html).toMatch(/<a href="mailto:contact@palova\.fr[^"]*"[^>]*border-radius:999px/);
    // ⚠️ « ou répondez à ce mail » reste écrit : un client sans mailto configuré n'ouvre rien.
    expect(html).toContain('r&eacute;pondez simplement &agrave; ce mail');
  });

  // ⚠️ UNE seule sollicitation : la démonstration aux couleurs du club. Pas d'appel téléphonique
  // (décision d'Emil, 2026-09-12), et le club de démonstration reste offert en LIEN, jamais en
  // second bouton — il disputerait le clic au seul geste demandé.
  it('ne demande qu’une chose, et n’offre qu’un bouton', () => {
    const { html } = buildProspectFollowUpEmail(input);
    const boutons = html.match(/border-radius:999px;background:/g) ?? [];
    expect(boutons).toHaveLength(1);
    expect(html).toContain('Je veux ma d&eacute;mo gratuite');
    expect(html).toContain('le visiter');
    expect(html).not.toMatch(/appelez-moi|au t&eacute;l&eacute;phone/);
  });

  it('rappelle le prix « 0 € par mois » en une phrase, texte et HTML', () => {
    const mail = buildProspectFollowUpEmail(input);
    expect(mail.text).toContain('0 € par mois pour votre club');
    expect(mail.html).toContain('0&nbsp;&euro; par mois pour votre club');
  });

  it('porte le lien de la démonstration, codé', () => {
    const mail = buildProspectFollowUpEmail(input);
    expect(mail.html).toContain('https://demo.palova.fr/?c=K7M2QX');
    expect(mail.text).toContain('https://demo.palova.fr/?c=K7M2QX');
  });

  // ⚠️ Obligations LCEN et RFC 8058 : une relance est une prospection à part entière, elle
  // porte les mêmes mentions que le premier envoi. Les alléger « parce que c'est un rappel »
  // est exactement la faute qui abîme un domaine expéditeur.
  it('identifie l’expéditeur et porte le lien de désinscription, en HTML ET en texte', () => {
    const mail = buildProspectFollowUpEmail(input);
    for (const part of [mail.html, mail.text]) {
      expect(part).toContain(input.unsubscribeUrl);
      expect(part).toMatch(/Exemple Studio/);
      expect(part).toMatch(/SIRET/);
    }
  });

  it('ne laisse aucun gabarit non substitué', () => {
    const mail = buildProspectFollowUpEmail(input);
    expect(mail.html).not.toContain('{{');
    expect(mail.text).not.toContain('{{');
  });

  it('échappe le nom du club dans le HTML', () => {
    const mail = buildProspectFollowUpEmail({ ...input, clubName: 'Padel & <Co>' });
    expect(mail.html).toContain('Padel &amp; &lt;Co&gt;');
    expect(mail.html).not.toContain('<Co>');
  });
});

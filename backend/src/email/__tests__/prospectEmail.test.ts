import { buildProspectEmail } from '../templates/prospectEmail';

const input = {
  clubName: 'Padel Altitude',
  platformUrl: 'https://palova.fr/?c=K7M2QX',
  demoUrl: 'https://demo.palova.fr/?c=K7M2QX',
  unsubscribeUrl: 'https://api.palova.fr/api/invite/stop?token=abc.def',
};

describe('buildProspectEmail', () => {
  // ⚠️ L'objet dit CE QUE C'EST, rien de plus (Emil, 2026-09-12, après trois essais rejetés :
  // une question rhétorique « Et si tout le padel de X tenait dans une seule appli ? », une offre
  // « Une démo aux couleurs de X », puis un catalogue « X : réservation, caisse et tournois »).
  // ⚠️ Sous 50 caractères : un téléphone coupe vers 35, et « Le nouveau logiciel de réservation… »
  // doit se suffire. C'est aussi pourquoi il ne porte ni le nom du club ni « de padel » — les deux
  // tomberaient après la coupe.
  it('le sujet annonce le logiciel, sans promesse ni question rhétorique', () => {
    const mail = buildProspectEmail(input);
    expect(mail.subject).toBe('Votre logiciel de club, 0 € par mois');
    expect(mail.subject).not.toContain('?');
    expect(mail.subject.length).toBeLessThanOrEqual(50);
    // ⚠️ Tout le mail tient dans « aussi » : la deuxième phrase de la lettre reprend le mot, pour
    // qu'elle tienne la promesse de son titre tout de suite. Les deux doivent rester d'accord.
    expect(mail.text).toContain('il les remplit');
    // Le sujet ne dépend pas du club : le même pour tous, donc rien à tronquer au mauvais endroit.
    const long = buildProspectEmail({ ...input, clubName: 'Complexe Sportif de Saint-Germain-en-Laye' });
    expect(long.subject).toBe(mail.subject);
  });

  // ⚠️ Palova n'est PAS un logiciel de padel (Emil, 2026-09-12) : cinq sports partagent la même
  // grille, et la cible commerciale est justement le club de tennis qui a ouvert du padel.
  // ⚠️ « Sports de raquette », jamais la liste des cinq : elle allongeait la première phrase de
  // trois lignes pour une information que l'expression donne d'un mot.
  it('s’adresse à tous les sports de raquette, pas au seul padel', () => {
    const mail = buildProspectEmail(input);
    expect(mail.text).toContain('Tous vos sports de raquette dans la même grille');
    // Le padel reste nommé une fois, sur la ligne du niveau, parce que le niveau n'existe que là.
    expect(mail.text).toMatch(/Le niveau\. Au padel/);
  });

  // ⚠️ LA différence de Palova, et elle est posée juste après la liste des fonctions :
  // c'est à cet endroit précis que le gérant compare. Elle vivait dans la
  // ligne tarifaire, en gris sous le prix, où elle était noyée.
  // ⚠️ « Prélève une commission », le terme du métier — pas « ne prend pas un centime », jugé trop
  // familier (Emil, 2026-09-12). Et le contraste des deux modèles (abonnement contre pourcentage)
  // est l'intérêt de la phrase : le raccourcir le perd.
  it('pose la différence commerciale après la liste, sans nommer personne', () => {
    const mail = buildProspectEmail(input);
    expect(mail.text).toContain('Palova est gratuit pour votre club');
    expect(mail.text).toContain('vous touchez 100 % du prix de vos réservations');
    // ⚠️ « Tout se fait dans l'appli » : le joueur ne sort pas pour s'organiser ou pour payer.
    expect(mail.text).toContain("sans jamais quitter l'appli");
    // Elle tombe après les cinq fonctions, avant le bouton de démonstration.
    const lastFeature = mail.text.indexOf('Le direct.');
    const claim = mail.text.indexOf('vous touchez 100 %');
    const demo = mail.text.indexOf('Essayer le club de démonstration');
    expect(lastFeature).toBeLessThan(claim);
    expect(claim).toBeLessThan(demo);
  });

  // ⚠️ LA propriété de cette lettre, et la raison de la refonte du 2026-09-12 : la version de
  // 690 mots (hero, ornement dessiné, six blocs de bénéfices, trois sections titrées) a produit
  // 2 visites réellement humaines et 0 réponse sur 230 envois. Une plaquette se lit comme une
  // plaquette. Si la lettre se remet à grossir, ce test le dit.
  // ⚠️ Le compte inclut la signature et les mentions légales (~60 mots incompressibles) : le
  // corps lisible vise ~280 mots, le plafond est donc posé au-dessus. Il est monté quatre fois le
  // 2026-09-12 (260, 275, 300, 345), à chaque fois pour une décision produit et non par dérive :
  // les quatre fonctions vedettes à la place de six lignes plates, leur réécriture en français
  // parlé (une phrase qui sonne humaine est plus longue qu'une phrase optimisée), la différence
  // commerciale remontée de la ligne tarifaire, puis le chat ajouté à la liste. Le plafond doit
  // dire ce qu'on veut aujourd'hui, sinon on le contourne en rognant ailleurs ce qui compte.
  // ⚠️ Il reste un plafond : la version d'origine faisait 690 mots pour 0 réponse sur 230 envois.
  it('tient en ~280 mots de corps, mentions légales comprises', () => {
    // ⚠️ Mesuré sur le nom de club le plus long de la liste de démarchage, pas sur un nom court :
    // le nom paraît trois fois dans la lettre, et la garde doit tenir pour TOUS les clubs.
    const mail = buildProspectEmail({ ...input, clubName: 'Complexe Sportif de Saint-Germain-en-Laye' });
    const words = mail.text.split(/\s+/).filter(Boolean).length;
    // 360 depuis le 2026-09-24 : page /pour-les-clubs + Facebook + LinkedIn + Instagram (demande d'Emil).
    // 420 depuis le 2026-11-29 : modèle gratuit, les deux cas (comptoir / en ligne) et la question
    // « combien vous coûte votre logiciel » sont dits en clair (demande d'Emil : offensif sur le prix).
    // 440 depuis le 2026-12-04 : la phrase « parmi les premiers » (demande d'Emil).
    expect(words).toBeLessThanOrEqual(440);
    // Le HTML suit : pas de mise en page qui réintroduirait par le décor ce qu'on a retiré au texte.
    // 13 200 depuis le restylage du 2026-12-04 (titres en Georgia : la police est répétée en ligne).
    expect(mail.html.length).toBeLessThan(13200);
  });

  // ⚠️ Ce que la lettre met en avant est LE LOGICIEL ET CE QU'IL FAIT (décision d'Emil du
  // 2026-09-12, sur un premier jet qui ouvrait sur « Emil Norvilède, fondateur de Palova » et
  // vendait d'abord la démonstration). Raccourcir ne veut pas dire taire les fonctions : six
  // lignes au lieu de six paragraphes. Les deux dernières (parties ouvertes, alertes) sont celles
  // qui distinguent Palova — elles restent même si la liste doit se réduire un jour.
  it('met le logiciel et ses fonctions en avant, l’expéditeur seulement en signature', () => {
    const mail = buildProspectEmail(input);
    // ⚠️ CES QUATRE-LÀ, et dans cet ordre (Emil, 2026-09-12) : ce sont celles qui distinguent Palova
    // ne fait. Le métier (planning, caisse, abonnements, carnets, tournois, site du club) tient
    // en une demi-phrase au-dessus — l'énumérer en liste diluerait ces quatre lignes.
    for (const feature of ['Les parties ouvertes.', 'Le niveau.', 'Le chat.', 'Les alertes.', 'Le direct.']) {
      expect(mail.text).toContain(feature);
    }
    expect(mail.html).toContain('>Les parties ouvertes.</strong>');
    expect(mail.text).toContain('Sans rafraîchir la page');
    // ⚠️ Le niveau dit « au padel », toujours : `sportHasLevels` ne rend vrai que pour lui, et la
    // lettre part aussi à des clubs de tennis, qui ont déjà le classement FFT.
    expect(mail.text).toMatch(/Le niveau\. Au padel/);
    // Le métier reste nommé, mais hors de la liste.
    for (const trade of ['planning', 'caisse', 'abonnements', 'tournois']) {
      expect(mail.text.toLowerCase()).toContain(trade);
    }
    // Le premier paragraphe parle du produit ; l'expéditeur n'arrive qu'à la signature.
    const cut = mail.text.indexOf('Nous pouvons aussi monter');
    expect(cut).toBeGreaterThan(0);
    const intro = mail.text.slice(0, cut);
    expect(intro).toContain("Palova, c'est le logiciel de votre club");
    expect(intro).not.toMatch(/fondateur/i);
  });

  // ⚠️ Un mail n'est pas une page web : ni webfont, ni image distante (Gmail et Outlook les
  // bloquent par défaut, et une lettre à trous ne se rattrape pas).
  it('n’embarque aucune image distante ni webfont', () => {
    const { html } = buildProspectEmail(input);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('fonts.googleapis');
    expect(html).not.toContain('@font-face');
  });

  // ⚠️ Les commentaires du gabarit sont écrits pour le mainteneur : ils nomment des décisions
  // internes, des dates et des tests. Un prospect qui affiche la source les lirait, et ça pèse
  // ~2 ko par envoi, 40 fois par jour.
  it('n’envoie aucun commentaire HTML', () => {
    const { html } = buildProspectEmail(input);
    expect(html).not.toContain('<!--');
    expect(html).not.toContain('⚠️');
    expect(html).not.toContain('Emil, 2026');
    // Le doctype n'est pas un commentaire : la lettre doit le garder.
    expect(html.startsWith('<!doctype html>')).toBe(true);
  });

  // ⚠️ Les tirets cadratins en rafale sont LA signature de l'écriture machine (Emil, 2026-09-12 :
  // « on voit trop que c'est de l'IA »). La version précédente en portait onze. Deux au plus,
  // c'est de la ponctuation ; onze, c'est un tic.
  it('ne ponctue pas la lettre au tiret cadratin', () => {
    const mail = buildProspectEmail(input);
    expect((mail.html.match(/—/g) ?? []).length).toBeLessThanOrEqual(2);
    expect((mail.text.match(/—/g) ?? []).length).toBeLessThanOrEqual(2);
  });

  it('ne laisse aucun gabarit non substitué', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).not.toContain('{{');
    expect(mail.html).not.toContain('[Club]');
    expect(mail.text).not.toContain('[Club]');
    expect(mail.html).not.toContain('raison personnalis');
  });

  it('porte les DEUX liens codés', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('https://demo.palova.fr/?c=K7M2QX');
    expect(mail.html).toContain('https://palova.fr/?c=K7M2QX');
    expect(mail.text).toContain('https://demo.palova.fr/?c=K7M2QX');
    expect(mail.text).toContain('https://palova.fr/?c=K7M2QX');
  });

  it('porte le lien de désinscription en HTML ET en texte', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain(input.unsubscribeUrl);
    expect(mail.text).toContain(input.unsubscribeUrl);
  });

  // ⚠️ Ce que la lettre vend est UNE démonstration aux couleurs du club — la seule chose de
  // l'ancienne version que personne n'avait jamais demandée, et la seule qui ne s'obtienne pas
  // en cliquant. Le produit, lui, s'explique sur la démo et sur palova.fr, tous deux à un clic.
  it('propose la démo personnalisée au nom du club, en HTML ET en texte', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('aux couleurs de Padel Altitude');
    expect(mail.html).toContain('C&rsquo;est gratuit, elle aussi');
    expect(mail.text).toContain('monter une démonstration aux couleurs de Padel Altitude');
    expect(mail.text).toContain("C'est gratuit");
  });

  // ⚠️ Palova n'est ni sur l'App Store ni sur le Play Store (next-pwa installé mais NON activé) :
  // la lettre ne promet jamais une appli à télécharger — un prospect qui la chercherait ne la
  // trouverait pas, et perdrait confiance dans tout le reste.
  it('ne promet aucune appli à télécharger', () => {
    const mail = buildProspectEmail(input);
    for (const version of [mail.html, mail.text]) {
      expect(version).not.toMatch(/App Store|Play Store/i);
      expect(version).not.toMatch(/t[ée]l[ée]charg\w+ (notre|l&#39;|l')?\s*appli/i);
    }
  });

  // ⚠️ Modèle gratuit (2026-11-29) : les deux cas sont dits en clair, dans le bandeau et en texte.
  it('dit les deux cas : 0 € au comptoir, 100 % du prix en ligne', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('0&nbsp;&euro; par mois.');
    expect(mail.text).toContain('Paiement au comptoir : 0 € pour vous, et 0 € pour vos joueurs.');
    expect(mail.text).toContain('Paiement en ligne : 100 % du prix pour vous. Le joueur ajoute 0,10 € par place.');
  });

  it('annonce la gratuité pour le club et le frais en ligne du joueur, sans jamais « aucune commission »', () => {
    const mail = buildProspectEmail(input);
    for (const version of [mail.html, mail.text]) {
      expect(version).toMatch(/gratuit pour votre club/);
      expect(version).toMatch(/0,10/);
      expect(version.toLowerCase()).not.toMatch(/aucune commission|membres actifs|ht\/mois|clubs fondateurs/);
    }
    expect(mail.text).toContain('sans abonnement ni engagement');
  });

  // ⚠️ L'objection nº 1 (« on a déjà un logiciel ») est levée en UNE phrase, et par le bas : ce
  // qu'on demande n'est pas de changer d'outil, c'est de regarder. La version longue y consacrait
  // un paragraphe entier, dans une lettre que personne n'a lue.
  it('lève l’objection « j’ai déjà un logiciel » sans demander d’en changer', () => {
    const mail = buildProspectEmail(input);
    expect(mail.text).toContain('Vous avez déjà un logiciel ? Mettez votre facture du mois à côté, et comparez.');
    expect(mail.html).toContain('et comparez');
  });

  // ⚠️ La lettre courte ne parle plus de reprise de données ni d'installation — elle ne doit
  // surtout pas se remettre à promettre que le club n'aura rien à faire. Il lui reste son socle
  // légal (6 champs bloquants, cf. legalSocle.ts), le KYC de son compte d'encaissement, et rien
  // ne s'importe de son ancien logiciel.
  it('ne promet jamais que le club n’aura rien à faire', () => {
    const mail = buildProspectEmail(input);
    for (const version of [mail.html, mail.text]) {
      expect(version).not.toMatch(/rien (&agrave;|à) saisir/);
      expect(version).not.toMatch(/reprise de (vos )?donn/i);
      expect(version).not.toMatch(/(nous )?(importons|transf[ée]rons) vos/i);
    }
  });

  it('identifie l’expéditeur dans les deux versions', () => {
    const mail = buildProspectEmail(input);
    expect(mail.text).toContain('contact@palova.fr');
    expect(mail.html).toContain('contact@palova.fr');
  });

  // ⚠️ Décision d'Emil du 2026-09-22 : la lettre est signée de la MARQUE. Ni patronyme, ni
  // prénom, ni « L'équipe Palova » (un « nous » d'agence dans une lettre écrite au « je »).
  it('signe de la marque, sans identité de personne ni « équipe » anonyme', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('<strong>Palova</strong>');
    expect(mail.text).toMatch(/\nPalova\n/);
    for (const v of [mail.html, mail.text]) {
      expect(v).not.toContain('Norvilr');
      expect(v).not.toMatch(/\bEmil\b/);
      expect(v).not.toMatch(/fondateur de Palova/);
    }
    expect(mail.html).not.toContain('L&#39;&eacute;quipe Palova');
    expect(mail.text).not.toContain('L\'équipe Palova');
  });

  it('ne laisse jamais un gabarit de téléphone visible', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).not.toContain('{{PHONE}}');
    expect(mail.html).not.toMatch(/0\d\s*X{2}/i);
    expect(mail.text).not.toMatch(/0\d\s*X{2}/i);
  });

  it('donne un numéro appelable d’un pouce, insécable, dans les deux versions', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('href="tel:+33639980001"');
    expect(mail.html).toContain('06&nbsp;39&nbsp;98&nbsp;00&nbsp;01');
    expect(mail.text).toContain('06 39 98 00 01');
  });

  // ⚠️ Un seul bouton NOIR (et non plus « un seul bouton plein ») : depuis le 2026-09-12 le club
  // de démonstration a lui aussi un bouton plein, en bleu, parce qu'on ne le voyait pas assez.
  // Les deux restent distincts — bleu = essayer tout de suite, noir = me demander ma démo.
  it('un seul bouton NOIR, et c’est celui de la démo dédiée', () => {
    const mail = buildProspectEmail(input);
    // Depuis le 2026-12-04 (restylage « plus classe ») : bouton à CONTOUR noir, plus plein.
    const filled = mail.html.match(/border:1px solid #181d26;background:#ffffff/g) ?? [];
    expect(filled).toHaveLength(1);
    expect(mail.html).toContain('Je veux ma d&eacute;mo gratuite');
    // Le mailto est pré-rempli : rien à rédiger pour le prospect.
    expect(mail.html).toContain(`mailto:contact@palova.fr?subject=${encodeURIComponent('Démo Palova pour Padel Altitude')}`);
    expect(mail.html).toContain('&amp;body=');
    // ⚠️ « ou répondez à ce mail » reste écrit : un client sans mailto configuré n'ouvre rien.
    expect(mail.html).toContain('r&eacute;pondez &agrave; ce mail');
  });

  it('ne met aucun nom de club dans un libellé de bouton (débordement mobile)', () => {
    const long = buildProspectEmail({ ...input, clubName: 'Complexe Sportif de Saint-Germain-en-Laye' });
    const labels = [...long.html.matchAll(/border-radius:6px;">([^<]+)<\/a>/g)].map((m) => m[1]);
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label).not.toContain('Saint-Germain');
      // Une entité (`&eacute;`) ne pèse qu'un caractère à l'écran.
      expect(label.replace(/&[a-z]+;/g, 'x').length).toBeLessThanOrEqual(32);
    }
  });

  // ⚠️ PAS de P.-S. (Emil, 2026-09-12). Mais la porte de sortie reste écrite, fondue dans la ligne
  // de réponse : sans elle, un « non » coûte un silence gêné — et un silence ne se distingue pas
  // d'un mail jamais ouvert.
  it('offre une porte de sortie, sans P.-S., et identifie légalement l’éditeur', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).not.toContain('P.-S.');
    expect(mail.text).not.toContain('P.-S.');
    expect(mail.text).toContain('nous n\'insistons pas');
    expect(mail.html).toContain('nous n&rsquo;insistons pas');
    expect(mail.html).toContain('123&nbsp;456&nbsp;789&nbsp;00014');
    expect(mail.text).toContain('123 456 789 00014');
    expect(mail.text).toContain('RGPD');
  });

  // ⚠️ Le club de démonstration est un BOUTON, pas une ligne de texte en pied (Emil, 2026-09-12 :
  // « on ne voit pas assez le lien vers la démo »), et il vient juste après la liste des fonctions
  // — le geste naturel après les avoir lues est « montrez-moi », et c'est le seul qui ne demande
  // d'écrire à personne.
  it('donne au club de démonstration son propre bouton, avant la démo dédiée', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).toContain('Essayer le club de d&eacute;monstration');
    expect(mail.text).toContain(`Essayer le club de démonstration : ${input.demoUrl}`);
    const demoButton = mail.html.indexOf('Essayer le club de d&eacute;monstration');
    const ownDemo = mail.html.indexOf('aux couleurs de Padel Altitude');
    expect(demoButton).toBeGreaterThan(-1);
    expect(demoButton).toBeLessThan(ownDemo);
    // ⚠️ La ligne sous le bouton dit ce qu'on peut FAIRE (Emil, 2026-09-12) : « promenez-vous
    // dedans » laissait croire à une visite guidée en lecture seule, alors que tout est cliquable.
    for (const action of ['réserver un terrain', 'rejoindre une partie', 'vous inscrire à un tournoi']) {
      expect(mail.text).toContain(action);
    }
    expect(mail.text).toContain("Rien n'est en lecture seule");
  });

  it('n’affirme pas que des joueurs cherchent déjà où jouer sur palova.fr', () => {
    const mail = buildProspectEmail(input);
    expect(mail.html).not.toContain('l&agrave; o&ugrave; les joueurs cherchent o&ugrave; jouer');
    expect(mail.text).not.toContain('là où les joueurs cherchent où jouer');
  });

  it('échappe le nom du club dans le HTML', () => {
    const mail = buildProspectEmail({ ...input, clubName: 'Padel & <Co>' });
    expect(mail.html).toContain('Padel &amp; &lt;Co&gt;');
    expect(mail.html).not.toContain('<Co>');
  });
});

// ⚠️ PALOVA PARLE EN « NOUS » (décision d'Emil du 2026-12-07) : un club qui confie sa caisse et
// ses réservations ne doit pas lire qu'une seule personne est derrière. Aucun « je » de
// l'expéditeur dans les trois lettres. Seules exceptions : les phrases écrites À LA PLACE du club
// (le bouton « Je veux ma démo gratuite », le corps du mail de réponse « Je souhaite voir… »).
describe('lettres de prospection : Palova parle en « nous »', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { buildProspectFollowUpEmail } = require('../templates/prospectFollowUpEmail');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { buildProspectShortEmail } = require('../templates/prospectShortEmail');
  const builders = { longue: buildProspectEmail, relance: buildProspectFollowUpEmail, courte: buildProspectShortEmail };
  // Le texte lisible : sans commentaires ni balises, entités décodées, phrases du club retirées.
  const lisible = (s: string) => s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/href="mailto:[^"]*"/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&rsquo;/g, '’').replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/g, 'e')
    .replace(/Je veux ma d[ée]mo gratuite/g, '');
  const premiereSingulier = /(?<!\p{L})(?:(?:je|moi|me)(?!\p{L})|[jm]['’])/iu;

  for (const [nom, build] of Object.entries(builders)) {
    it(`lettre ${nom} : ni « je » ni « moi »`, () => {
      const mail = (build as typeof buildProspectEmail)(input);
      expect(lisible(mail.text)).not.toMatch(premiereSingulier);
      expect(lisible(mail.html)).not.toMatch(premiereSingulier);
    });
  }
});

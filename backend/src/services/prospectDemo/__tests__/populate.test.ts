import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { demoClubData, demoClubRow, DEMO_PLAYER_ACCOUNT, demoPlayingSide, ecrireLogoClub, ecrirePhotoDemo, logoDeSecours, playerPasswordFor, tournamentFits, TOURNAMENTS_VITRINE, EVENTS_VITRINE } from '../populate';
import { validateDefinition } from '../definition';
import { DEMO_PHOTO_PREFIX } from '../markers';

const DEF = validateDefinition({
  name: 'Padel du Lac',
  address: '4 route des Étangs',
  city: 'Annecy',
  postalCode: '74000',
  accent: '#007a3d',
  courts: [{ coverage: 'indoor', price: 28, offPeakPrice: 22 }],
  weeklyHours: { 1: { open: '07:00', close: '23:00' } },
});

describe('demoClubData', () => {
  const data = demoClubData(DEF);

  it('publie le site (le prospect doit voir son club sans se connecter)', () => {
    expect(data.sitePublished).toBe(true);
  });

  it('n’expose le club sur AUCUNE surface d’agrégation', () => {
    // ⚠️ Un VRAI club, avec des données inventées, ne doit jamais apparaître dans l'annuaire
    // national ni dans les rails de la plateforme. C'est la garantie la plus importante ici.
    expect(data.listedInDirectory).toBe(false);
    expect(data.listTournamentsNationally).toBe(false);
    expect(data.listOpenMatchesNationally).toBe(false);
  });

  it('exempte le club de facturation', () => {
    expect(data.billingExempt).toBe(true);
  });

  it('n’encaisse RIEN en ligne — Stripe éteint, et éteint à chaque rejeu', () => {
    // ⚠️ Une démonstration ne doit jamais ouvrir un tunnel de carte bancaire : la clé Stripe de
    // production est une clé de TEST, donc la vraie carte du prospect serait refusée devant lui.
    // Les quatre colonnes sont posées explicitement (et pas laissées au défaut de la colonne)
    // parce que `populateDemoClub` fait un UPSERT : ce qui n'est pas écrit n'est pas remis à
    // zéro, et un club de démonstration branché à la main resterait branché.
    expect(data.stripeAccountId).toBeNull();
    expect(data.stripeAccountStatus).toBe('NONE');
    expect(data.requireOnlinePayment).toBe(false);
    expect(data.requireCardFingerprint).toBe(false);
  });

  it('porte les horaires de la fiche', () => {
    expect(data.weeklyHours).toEqual({ 1: { open: '07:00', close: '23:00' } });
  });

  it('porte un socle légal qui DIT qu’il est fictif', () => {
    // Les mentions légales sont servies même sans ClubPage (`getPublicPage` replie sur le
    // modèle) : elles ne doivent jamais imiter un établissement réel.
    expect(data.siret).toMatch(/fictif/i);
    expect(data.legalEntityName).toContain('Padel du Lac');
    expect(data.legalEntityName).toMatch(/démonstration|fictif/i);
  });

  it('ne porte aucun SIRET plausible', () => {
    // Un SIRET valide au sens de Luhn est une affirmation vérifiable, pas un décor :
    // il peut désigner une société réelle (retrait du 2026-08-05, à ne pas défaire).
    expect(data.siret).not.toMatch(/^\d{14}$/);
  });

  it('porte l’identité visuelle de la fiche', () => {
    expect(data.accentColor).toBe('#007a3d');
    expect(data.name).toBe('Padel du Lac');
    expect(data.city).toBe('Annecy');
    expect(data.slug).toBe('demo-padel-du-lac');
  });

  it('utilise le fuseau de Paris', () => {
    expect(data.timezone).toBe('Europe/Paris');
  });

  it('n’adresse les comptes de contact qu’au domaine bloqué au transport', () => {
    expect(data.contactEmail).toContain('@demo.palova.fr');
    expect(data.legalEmail).toContain('@demo.palova.fr');
  });
});

/**
 * ⚠️ Sans logo, le club de démonstration affiche celui de PALOVA — sur son en-tête, sa carte
 * « Le club », son écran d'accueil et ses emails. C'est exactement le contraire de ce que la
 * démonstration doit prouver (« votre site, à vos couleurs »), et c'est ce que voit le prospect
 * en ouvrant le lien du mail de prospection.
 */
describe('DEMO_PLAYER_ACCOUNT', () => {
  it('fait apparaître les joueurs du décor au classement du club', () => {
    // ⚠️ `showInLeaderboard` est un OPT-IN, faux par défaut sur `User` — un vrai joueur choisit
    // d'y figurer. Les comptes du décor, eux, sont fictifs et n'ont personne pour cocher la case :
    // sans ce réglage, les TROIS portes du classement (section du Club-house, carte en pied de
    // /parties, tuile « Ma place » du profil) s'ouvrent sur « Aucun joueur classé », alors que le
    // décor a de quoi remplir la page. C'est le seul verrou qui manquait : les deux autres
    // (5 matchs joués, 4 adversaires distincts) sont déjà franchis par le bloc d'historique.
    expect(DEMO_PLAYER_ACCOUNT.showInLeaderboard).toBe(true);
  });

  it('vaut aussi au REJEU — le décor se répare, il ne se contente pas de naître juste', () => {
    // ⚠️ Le réglage doit vivre dans le `update:` des upserts autant que dans le `create:` :
    // les bases déjà semées (dev, préprod, prod) portent des comptes créés avant ce correctif,
    // et c'est un rejeu du seed — pas une migration — qui les rattrape.
    expect(DEMO_PLAYER_ACCOUNT.emailVerified).toBe(true);
  });
});

describe('ecrireLogoClub', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-logo-'));
  const prevUploads = process.env.UPLOADS_DIR;
  beforeAll(() => { process.env.UPLOADS_DIR = dir; });
  afterAll(() => {
    if (prevUploads === undefined) delete process.env.UPLOADS_DIR; else process.env.UPLOADS_DIR = prevUploads;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('écrit un VRAI fichier là où l’upload d’un logo le déposerait', () => {
    // ⚠️ Pas de data-URI : `assetUrl()` ne laisse passer que http(s) et préfixe tout le reste
    // par l'URL de l'API — un `data:` en ressortirait cassé (même piège que les logos sponsors).
    const url = ecrireLogoClub('demo-padel-du-lac', 'Padel du Lac', '#007a3d');
    expect(url).toBe('/uploads/logos/demo-padel-du-lac.svg');
    expect(fs.existsSync(path.join(dir, 'logos', 'demo-padel-du-lac.svg'))).toBe(true);
  });

  it('porte les initiales du club et sa teinte', () => {
    ecrireLogoClub('demo-padel-du-lac', 'Padel du Lac', '#007a3d');
    const svg = fs.readFileSync(path.join(dir, 'logos', 'demo-padel-du-lac.svg'), 'utf8');
    // « du » est un mot outil : « Padel du Lac » donne PL, jamais PD.
    expect(svg).toContain('>PL<');
    expect(svg).toContain('#007a3d');
  });

  it('ne remplace JAMAIS le logo déjà posé (la démo personnalisée porte celui du prospect)', () => {
    // Le décor est rejouable : sans ce garde-fou, rafraîchir une démonstration effacerait le
    // vrai logo du club, téléversé par le super-admin après la préparation.
    expect(logoDeSecours({ slug: 'demo-x', name: 'X', logoUrl: '/uploads/logos/vrai.png' }, '#096aca')).toBeNull();
  });

  it('pose une pastille quand le club n’a aucun logo', () => {
    expect(logoDeSecours({ slug: 'demo-x', name: 'Padel du Lac', logoUrl: null }, '#007a3d'))
      .toBe('/uploads/logos/demo-x.svg');
  });

  it('reste un SVG valide quand le nom porte une esperluette', () => {
    // Un `&` nu invalide le XML : le logo ne se chargeait pas du tout (vécu sur les sponsors).
    const url = ecrireLogoClub('demo-raquettes-co', 'Raquettes & Co', '#096aca');
    const svg = fs.readFileSync(path.join(dir, url.replace('/uploads/', '')), 'utf8');
    expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#)/);
    expect(svg).toContain('>RC<');
  });
});

describe('ecrirePhotoDemo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'palova-photo-'));
  const prevUploads = process.env.UPLOADS_DIR;
  beforeAll(() => { process.env.UPLOADS_DIR = dir; });
  afterAll(() => {
    if (prevUploads === undefined) delete process.env.UPLOADS_DIR; else process.env.UPLOADS_DIR = prevUploads;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('le cliché est bien VERSIONNÉ dans le dépôt', () => {
    // ⚠️ Le seul garde-fou contre une disparition silencieuse : sans le fichier,
    // `ecrirePhotoDemo` rend `null` et le décor perd ses photos sans que rien ne le dise.
    // Il vit dans `assets/` (copié dans l'image Docker) et NON dans `uploads/`, qui est un
    // volume exclu de l'image.
    const asset = path.join(process.cwd(), 'assets', 'demo', 'court-couvert.jpg');
    expect(fs.existsSync(asset)).toBe(true);
  });

  it('copie un VRAI fichier là où un téléversement le déposerait', () => {
    const url = ecrirePhotoDemo('courts', 'demo-padel-du-lac-court-1');
    expect(url).toBe(`/uploads/courts/${DEMO_PHOTO_PREFIX}demo-padel-du-lac-court-1.jpg`);
    expect(fs.existsSync(path.join(dir, 'courts', `${DEMO_PHOTO_PREFIX}demo-padel-du-lac-court-1.jpg`))).toBe(true);
  });

  it('porte le préfixe de purge — c’est à lui que la conversion s’accroche', () => {
    const url = ecrirePhotoDemo('covers', 'club-1');
    expect(path.basename(url!)).toMatch(new RegExp(`^${DEMO_PHOTO_PREFIX}`));
  });

  it('donne un fichier DISTINCT par terrain', () => {
    // ⚠️ Remplacer la photo d'un terrain depuis l'admin supprime le fichier précédent
    // (`deleteUploadedCourtPhoto`) : mutualisé, le premier remplacement casserait l'image de
    // tous les autres terrains du club.
    const a = ecrirePhotoDemo('courts', 'demo-x-court-1');
    const b = ecrirePhotoDemo('courts', 'demo-x-court-2');
    expect(a).not.toBe(b);
  });

  it('rejoue à l’identique, sans empiler de fichiers', () => {
    // Le décor est rejoué chaque nuit : un nom horodaté remplirait le volume de production.
    ecrirePhotoDemo('courts', 'demo-y-court-1');
    ecrirePhotoDemo('courts', 'demo-y-court-1');
    const fichiers = fs.readdirSync(path.join(dir, 'courts')).filter((f) => f.includes('demo-y-court-1'));
    expect(fichiers).toHaveLength(1);
  });
});

describe('tournamentFits — un gabarit doit tenir dans l’effectif', () => {
  // ⚠️ `nextPair` ne réutilise JAMAIS un joueur dans un même tournoi : un tableau MESSIEURS
  // de N binômes consomme 2N hommes distincts. Sous le seuil, la boucle sort sans un mot et
  // le tournoi s'affiche « 9/16 » en production — c'est arrivé, cf. spec du 2026-08-10.
  const MALES = 44;   // club vitrine : 88 membres, moitié / moitié
  const FEMALES = 44;

  it('accepte un tableau qui tient', () => {
    expect(tournamentFits({ gender: 'MEN', confirmed: 16, wait: 3 }, 44, 44)).toBe(true);
  });

  it('refuse un tableau MESSIEURS trop gros (2 hommes par binôme)', () => {
    expect(tournamentFits({ gender: 'MEN', confirmed: 22, wait: 1 }, 44, 44)).toBe(false);
  });

  it('refuse un tableau DAMES trop gros', () => {
    expect(tournamentFits({ gender: 'WOMEN', confirmed: 23, wait: 0 }, 44, 44)).toBe(false);
  });

  it('compte un binôme MIXTE comme 1 homme + 1 femme', () => {
    expect(tournamentFits({ gender: 'MIXED', confirmed: 44, wait: 0 }, 44, 44)).toBe(true);
    expect(tournamentFits({ gender: 'MIXED', confirmed: 45, wait: 0 }, 44, 44)).toBe(false);
  });

  it('TOUS les gabarits vitrine tiennent dans 88 membres', () => {
    for (const g of TOURNAMENTS_VITRINE) {
      expect({ name: g.name, fits: tournamentFits(g, MALES, FEMALES) })
        .toEqual({ name: g.name, fits: true });
    }
  });

  it('remplit le calendrier dans les DEUX sens', () => {
    // ⚠️ Le club doit avoir un passé (« il tourne depuis un moment ») ET un calendrier qui va
    // loin : un prospect qui faisait défiler les tournois tombait sur le vide après J+70.
    expect(TOURNAMENTS_VITRINE.length).toBe(20);
    expect(TOURNAMENTS_VITRINE.filter((g) => g.startInDays < 0).length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...TOURNAMENTS_VITRINE.map((g) => g.startInDays))).toBeGreaterThanOrEqual(90);
  });

  it('montre les états qu’un club rencontre', () => {
    // ⚠️ L'état annulé n'était sur aucune carte du décor, alors que c'est le seul que le club
    // craint de ne pas savoir gérer.
    const etats = new Set(TOURNAMENTS_VITRINE.map((g) => g.status));
    expect(etats).toEqual(new Set(['PUBLISHED', 'DRAFT', 'CANCELLED']));
    // … et un tableau COMPLET avec sa liste d'attente, la démonstration de la promo auto.
    expect(TOURNAMENTS_VITRINE.some((g) => g.confirmed === g.maxTeams && g.wait > 0)).toBe(true);
  });
});

describe('playerPasswordFor', () => {
  it('rend le mot de passe joueur quand il est fourni', () => {
    expect(playerPasswordFor({ password: 'staff-motdepasse', playerPassword: 'joueur-motdepasse' }))
      .toBe('joueur-motdepasse');
  });

  it('retombe sur le mot de passe du staff quand aucun n’est fourni', () => {
    // Comportement d'AVANT, à l'identique : sans la variable, rien ne change et rien n'est annoncé.
    expect(playerPasswordFor({ password: 'staff-motdepasse' })).toBe('staff-motdepasse');
  });

  it('ignore un mot de passe joueur trop court', () => {
    expect(playerPasswordFor({ password: 'staff-motdepasse', playerPassword: 'court' }))
      .toBe('staff-motdepasse');
  });
});

describe('le gérant ne reçoit JAMAIS le mot de passe des joueurs', () => {
  // ⚠️ Test de SOURCE, faute de base de test côté backend (même dispositif que
  // `scoreFormat.test.ts` côté frontend, qui LIT le fichier de l'autre camp).
  //
  // L'invariant est structurel : le hash du mot de passe joueur ne doit être POSÉ que dans
  // l'unique `user.upsert` de la boucle des membres (son `update` et son `create`). Une
  // troisième pose signifie qu'on l'a mis sur le gérant ou sur le staff, c'est-à-dire qu'on a
  // rouvert la faille que ce test referme.
  //
  // On compte `password: hashedPlayer`, pas `hashedPlayer` : le nom apparaît aussi dans sa
  // déclaration et dans les commentaires, qui ne posent rien.
  const source = fs.readFileSync(path.join(__dirname, '..', 'populate.ts'), 'utf8');
  // Le bloc qui monte l'équipe du club : du gérant jusqu'au début de la boucle des membres.
  const equipe = source.slice(source.indexOf('const ownerEmail'), source.indexOf('const males'));

  it('ne pose le hash joueur que sur les comptes membres', () => {
    const poses = source.match(/password: hashedPlayer/g) ?? [];
    expect(poses).toHaveLength(2); // l'`update` et le `create` du même upsert
  });

  it('pose le hash du staff sur le compte gérant, et JAMAIS celui des joueurs', () => {
    expect(equipe).toContain('password: hashed,');
    expect(equipe).not.toContain('hashedPlayer');
  });
});

describe('demoClubRow', () => {
  const OPTS = {
    password: 'staff-motdepasse',
    playerPassword: 'joueur-motdepasse',
    members: 88,
    vitrine: true,
    memberScope: '0',
    staffScope: '',
    phoneSeed: 3,
  };
  const row = demoClubRow(DEF, OPTS, { userId: 'u-1', email: 'lucas.martin.00@demo.palova.fr' });

  it('garde la fiche telle quelle, pour pouvoir rejouer le décor à l’identique', () => {
    expect(row.definition).toEqual(DEF);
  });

  it('garde les portées d’adresses des comptes fictifs', () => {
    // ⚠️ `memberScope`/`staffScope` changent les ADRESSES des comptes, donc l'identité de ce
    // qui est upserté. Rejouer avec les défauts créerait un second jeu de comptes et
    // laisserait le premier orphelin en production.
    expect(row.options).toMatchObject({ memberScope: '0', staffScope: '', members: 88, vitrine: true, phoneSeed: 3 });
  });

  it('n’enregistre AUCUN mot de passe', () => {
    // ⚠️ L'invariant le plus important de cette ligne : elle vit en base, elle est relue par
    // une tâche de nuit, et un mot de passe n'a rien à y faire — ils viennent de l'environnement.
    const json = JSON.stringify(row);
    expect(json).not.toContain('staff-motdepasse');
    expect(json).not.toContain('joueur-motdepasse');
    expect(json).not.toContain('password');
  });

  it('porte le joueur vitrine, adresse ET identifiant', () => {
    // L'adresse est dénormalisée exprès : `_resolve` la lit à CHAQUE page d'un club de
    // démonstration, et n'a pas à payer une jointure pour ça. L'identifiant sert au balayage.
    expect(row.playerUserId).toBe('u-1');
    expect(row.playerEmail).toBe('lucas.martin.00@demo.palova.fr');
  });
});

describe('demoPlayingSide', () => {
  it('donne un côté de jeu déclaré à chaque membre fictif, les trois valeurs représentées', () => {
    const sides = Array.from({ length: 40 }, (_, i) => demoPlayingSide(i));
    expect(sides.every((s) => s === 'LEFT' || s === 'RIGHT' || s === 'BOTH')).toBe(true);
    expect(new Set(sides).size).toBe(3);
  });

  it('est DÉTERMINISTE : le décor est rejoué chaque nuit et ne doit pas changer de forme', () => {
    expect(Array.from({ length: 12 }, (_, i) => demoPlayingSide(i)))
      .toEqual(Array.from({ length: 12 }, (_, i) => demoPlayingSide(i)));
    expect(demoPlayingSide(0)).toBe('LEFT');
  });

  it('accepte un index négatif sans rendre undefined', () => {
    expect(demoPlayingSide(-1)).toBe('BOTH');
  });
});

// Les dates du décor sont RELATIVES au jour du semis : un nom qui porte un jour, une heure ou une
// saison finit forcément faux (« Mêlée du mardi midi » un jeudi, « Nocturne Messieurs » à 9 h —
// audit du 2026-12-02).
describe('noms du décor sans jour, heure ni saison', () => {
  const INTERDIT = /lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|nocturne|midi|matin|soir(?!ée)|hiver|printemps|été|automne|rentrée|saint-|galette|fin de saison|fin de mois|janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre/i;
  // Exceptions assumées : l'heure de l'event correspond au nom (créé à cette heure-là).
  const ok = (e: { name: string; hour?: number }) =>
    (/Mêlée du soir/.test(e.name) && e.hour === 19) || (/Mêlée de midi/.test(e.name) && e.hour === 12)
    || (/Mêlée du matin/.test(e.name) && e.hour === 10);
  it('tournois', () => {
    for (const t of TOURNAMENTS_VITRINE) if (!ok(t)) expect(t.name).not.toMatch(INTERDIT);
  });
  it('animations', () => {
    for (const e of EVENTS_VITRINE) if (!ok(e)) expect(e.name).not.toMatch(INTERDIT);
  });
});

import { buildPlayerHelp, HELP_CATEGORIES } from '../playerHelp';
import type { PlayerHelpContext } from '../playerHelp/types';

/** Club « tout activé » : sert de base, chaque test dérive ce qu'il veut éteindre. */
export const fullCtx = (over: Partial<PlayerHelpContext> = {}): PlayerHelpContext => ({
  name: 'Padel Arena Paris', slug: 'padel-arena-paris', timezone: 'Europe/Paris',
  publicBookingDays: 7, memberBookingDays: 14,
  bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8, memberReleaseHour: 7,
  cancellationCutoffHours: 4, playerChangeCutoffHours: 2, refundOnCancelWithinCutoff: true,
  requireOnlinePayment: false, onlinePaymentActive: true,
  levelSystemEnabled: true,
  quotas: { model: 'UPCOMING', subscriber: { peak: 5, offPeak: null }, nonSubscriber: { peak: 2, offPeak: 4 } },
  offPeak: { 1: [{ start: 9, end: 12 }] },
  sports: [{ key: 'padel', name: 'Padel', durations: [60, 90] }],
  sellsPackages: true, sellsSubscriptions: true, hasLessons: true, hasEvents: true,
  legalEmail: 'contact@club.fr', legalPhone: '01 23 45 67 89',
  contactEmail: null, contactPhone: null, openingHoursText: null,
  clubAnswered: new Set<string>(),
  ...over,
});

const LEGACY_IDS = [
  'reserver', 'fenetre', 'quotas', 'annuler', 'remboursement', 'changer-joueurs',
  'paiement', 'securite-paiement', 'partie-ouverte', 'inscription-event',
  'creer-compte', 'pwa', 'contact',
];

describe('socle joueur', () => {
  it('garde les 13 ids historiques — ce sont des clés de surcharge', () => {
    const ids = buildPlayerHelp(fullCtx()).map((e) => e.id);
    for (const id of LEGACY_IDS) expect([id, ids.includes(id)]).toEqual([id, true]);
  });

  it('a des ids uniques', () => {
    const ids = buildPlayerHelp(fullCtx()).map((e) => e.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('ne sort que des rubriques déclarées, dans l’ordre déclaré', () => {
    const cats = buildPlayerHelp(fullCtx()).map((e) => e.category);
    for (const c of cats) expect(HELP_CATEGORIES).toContain(c);
    const order = cats.map((c) => HELP_CATEGORIES.indexOf(c));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('a des questions et des réponses non vides', () => {
    for (const e of buildPlayerHelp(fullCtx())) {
      expect([e.id, e.question.trim().endsWith('?')]).toEqual([e.id, true]);
      expect([e.id, e.answer.trim().length > 0]).toEqual([e.id, true]);
    }
  });

  it('interpole les fenêtres de réservation du club', () => {
    const answer = buildPlayerHelp(fullCtx()).find((e) => e.id === 'fenetre')!.answer;
    expect(answer).toContain('7 jours');
    expect(answer).toContain('14 jours');
  });
});

describe('conditions d’applicabilité', () => {
  it('un club sans paiement en ligne n’annonce pas le paiement en ligne', () => {
    const ids = buildPlayerHelp(fullCtx({ onlinePaymentActive: false, requireOnlinePayment: false })).map((e) => e.id);
    expect(ids).not.toContain('securite-paiement');
  });

  it('un club minimal reçoit strictement moins d’entrées qu’un club complet', () => {
    const complet = buildPlayerHelp(fullCtx()).length;
    const minimal = buildPlayerHelp(fullCtx({
      onlinePaymentActive: false, levelSystemEnabled: false, quotas: null,
      sellsPackages: false, sellsSubscriptions: false, hasLessons: false, hasEvents: false,
    })).length;
    expect(minimal).toBeLessThan(complet);
  });

  it('une entrée « à remplir par le club » ne sort pas tant que le club n’a pas répondu', () => {
    const sans = buildPlayerHelp(fullCtx()).map((e) => e.id);
    const avec = buildPlayerHelp(fullCtx({ clubAnswered: new Set(['acces-parking']) })).map((e) => e.id);
    expect(sans).not.toContain('acces-parking');
    expect(avec).toContain('acces-parking');
  });

  it('un club sans système de niveau ne voit aucune des 13 réponses de la rubrique niveau', () => {
    const ids = buildPlayerHelp(fullCtx({ levelSystemEnabled: false })).map((e) => e.id);
    expect(ids.some((id) => id.startsWith('niveau-'))).toBe(false);
  });

  it('un club avec le système de niveau voit les 13 réponses de la rubrique', () => {
    const ids = buildPlayerHelp(fullCtx({ levelSystemEnabled: true })).map((e) => e.id);
    expect(ids.filter((id) => id.startsWith('niveau-'))).toHaveLength(13);
  });

  // Ces deux réponses gardent tout leur sens sans classement (partager une partie, créer une
  // alerte) : c'est leur PHRASE qui doit s'adapter, pas l'entrée entière qu'il faut masquer.
  describe('club sans système de niveau : les réponses hors rubrique niveau ne parlent plus de niveau', () => {
    const answerOf = (id: string, levelSystemEnabled: boolean) =>
      buildPlayerHelp(fullCtx({ levelSystemEnabled })).find((e) => e.id === id)!.answer;

    it('« partager une partie » ne promet plus le niveau dans l’aperçu du lien', () => {
      expect(answerOf('partager-partie', true)).toContain('niveau');
      expect(answerOf('partager-partie', false)).not.toContain('niveau');
      // La réponse reste servie, et dit toujours l'essentiel.
      expect(answerOf('partager-partie', false)).toContain('places restantes');
    });

    it('« créer une alerte » n’offre plus la fourchette de niveau en option', () => {
      expect(answerOf('alerte-creer', true)).toContain('niveau');
      expect(answerOf('alerte-creer', false)).not.toContain('niveau');
      // Les deux formes d'alerte restent expliquées.
      expect(answerOf('alerte-creer', false)).toContain('récurrente');
    });
  });

  // La provenance de l'échelle a quitté le curseur de fourchette (réglage de réservation)
  // pour la FAQ : c'est ici, et nulle part ailleurs, qu'on l'explique aux joueurs.
  it('crédite la grille Padel Magazine et revendique les vannes', () => {
    const answer = buildPlayerHelp(fullCtx()).find((e) => e.id === 'niveau-source')!.answer;
    expect(answer).toContain('Padel Magazine');
    expect(answer).toMatch(/maison/);
  });

  // ⚠️ Les deux réponses qui décrivent l'échelle doivent MENER à la grille : la décrire en
  // huit mots (« 8 paliers nommés ») sans montrer ce que chaque palier veut dire laisse le
  // joueur exactement là où il était. La page existe depuis le 2026-08-12.
  it('les réponses sur l’échelle renvoient à la page /niveaux', () => {
    const entries = buildPlayerHelp(fullCtx());
    for (const id of ['niveau-echelle', 'niveau-source']) {
      expect([id, entries.find((e) => e.id === id)!.answer.includes('/niveaux')]).toEqual([id, true]);
    }
  });

  it('un club en ROLLING_SLOT n’affiche pas « à quelle heure ouvrent les créneaux »', () => {
    const ids = buildPlayerHelp(fullCtx({ bookingReleaseMode: 'ROLLING_SLOT' })).map((e) => e.id);
    expect(ids).not.toContain('ouverture-heure');
  });

  it('interpole l’heure d’ouverture en DAY_AT_HOUR', () => {
    const answer = buildPlayerHelp(fullCtx({ bookingReleaseMode: 'DAY_AT_HOUR', publicReleaseHour: 8 })).find((e) => e.id === 'ouverture-heure')!.answer;
    expect(answer).toContain('8 h');
  });

  it('un club sans heures creuses n’affiche pas la question dédiée', () => {
    const ids = buildPlayerHelp(fullCtx({ offPeak: null })).map((e) => e.id);
    expect(ids).not.toContain('heures-creuses');
  });

  it('interpole le vrai quota du club, pas une non-réponse générique', () => {
    const answer = buildPlayerHelp(fullCtx({ quotas: { model: 'UPCOMING', subscriber: { peak: 5, offPeak: null }, nonSubscriber: { peak: 2, offPeak: 4 } } })).find((e) => e.id === 'quotas')!.answer;
    expect(answer).toContain('2');
    expect(answer).toContain('5');
  });

  it('« annulation-club » distingue remboursement automatique et sans paiement en ligne', () => {
    const avecStripe = buildPlayerHelp(fullCtx({ onlinePaymentActive: true })).find((e) => e.id === 'annulation-club')!.answer;
    const sansStripe = buildPlayerHelp(fullCtx({ onlinePaymentActive: false })).find((e) => e.id === 'annulation-club')!.answer;
    expect(avecStripe).toMatch(/remboursé/i);
    expect(sansStripe).not.toMatch(/remboursé/i);
  });

  it('« payer-sur-place » disparaît si le club impose le paiement en ligne', () => {
    const sansObligation = buildPlayerHelp(fullCtx({ requireOnlinePayment: false })).map((e) => e.id);
    const avecObligation = buildPlayerHelp(fullCtx({ requireOnlinePayment: true })).map((e) => e.id);
    expect(sansObligation).toContain('payer-sur-place');
    expect(avecObligation).not.toContain('payer-sur-place');
  });

  it('un club qui ne vend pas de carnets n’affiche aucune des 3 questions carnet', () => {
    const ids = buildPlayerHelp(fullCtx({ sellsPackages: false })).map((e) => e.id);
    expect(ids).not.toContain('carnet-achat');
    expect(ids).not.toContain('carnet-decompte');
    expect(ids).not.toContain('carnet-validite');
  });

  it('un club qui ne vend pas d’abonnements n’affiche aucune des 4 questions abonnement', () => {
    const ids = buildPlayerHelp(fullCtx({ sellsSubscriptions: false })).map((e) => e.id);
    expect(ids).not.toContain('abo-souscrire');
    expect(ids).not.toContain('abo-couverture');
    expect(ids).not.toContain('abo-reconduction');
    expect(ids).not.toContain('abo-arreter');
  });

  it('« partie-niveau » ne sort que si le système de niveau est activé', () => {
    expect(buildPlayerHelp(fullCtx({ levelSystemEnabled: true })).map((e) => e.id)).toContain('partie-niveau');
    expect(buildPlayerHelp(fullCtx({ levelSystemEnabled: false })).map((e) => e.id)).not.toContain('partie-niveau');
  });

  it('un club sans tournois ni events n’affiche aucune des 8 questions conditionnées', () => {
    const ids = buildPlayerHelp(fullCtx({ hasEvents: false })).map((e) => e.id);
    for (const id of ['inscription-event', 'inscription-binome', 'attente-tournoi', 'payer-inscription', 'annuler-inscription', 'groupe-chat-event', 'contacter-ja', 'forfait-remplacant']) {
      expect(ids).not.toContain(id);
    }
    // Le calendrier national reste utile même sans events du club lui-même.
    expect(ids).toContain('calendrier-national');
  });

  it('« payer-inscription » exige à la fois des events ET le paiement en ligne actif', () => {
    expect(buildPlayerHelp(fullCtx({ hasEvents: true, onlinePaymentActive: false })).map((e) => e.id)).not.toContain('payer-inscription');
    expect(buildPlayerHelp(fullCtx({ hasEvents: true, onlinePaymentActive: true })).map((e) => e.id)).toContain('payer-inscription');
  });

  it('un club sans cours n’affiche aucune des 6 questions de la rubrique Cours & coachs', () => {
    const ids = buildPlayerHelp(fullCtx({ hasLessons: false })).map((e) => e.id);
    expect(ids.filter((id) => id.startsWith('cours-'))).toHaveLength(0);
  });

  it('un club avec des cours voit les 6 questions de la rubrique, dans la bonne rubrique', () => {
    const entries = buildPlayerHelp(fullCtx({ hasLessons: true }));
    const cours = entries.filter((e) => e.id.startsWith('cours-'));
    expect(cours).toHaveLength(6);
    expect(cours.every((e) => e.category === 'Cours & coachs')).toBe(true);
  });

  it('la rubrique Communauté (7 réponses) est toujours présente, quel que soit le club', () => {
    const complet = buildPlayerHelp(fullCtx()).filter((e) => e.category === 'Communauté');
    const minimal = buildPlayerHelp(fullCtx({
      onlinePaymentActive: false, levelSystemEnabled: false, quotas: null,
      sellsPackages: false, sellsSubscriptions: false, hasLessons: false, hasEvents: false,
    })).filter((e) => e.category === 'Communauté');
    expect(complet).toHaveLength(7);
    expect(minimal).toHaveLength(7);
  });

  it('la rubrique Mon compte & mes données compte 8 réponses, toujours présentes', () => {
    const entries = buildPlayerHelp(fullCtx()).filter((e) => e.category === 'Mon compte & mes données');
    expect(entries).toHaveLength(8);
  });
});

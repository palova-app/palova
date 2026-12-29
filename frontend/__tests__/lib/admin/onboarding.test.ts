import {
  buildChecklist, checklistProgress, resourceNames, pluralNoun,
  BOOKING_PRESETS, CANCEL_PRESETS, STEP_ORDER, ONBOARDING_HIDDEN_KEY,
} from '@/lib/admin/onboarding';
import { OnboardingStatus } from '@/lib/api';

const bare: OnboardingStatus = {
  hasLogo: false, sportsCount: 0, resourcesCount: 0,
  hasPresentation: false, stripeStatus: 'NONE', offersCount: 0, eventsCount: 0,
  hasLegalInfo: false,
};

describe('buildChecklist — la suite, et seulement la suite', () => {
  const full: OnboardingStatus = {
    hasLogo: true, sportsCount: 1, resourcesCount: 2, hasPresentation: true,
    stripeStatus: 'ACTIVE', offersCount: 1, eventsCount: 1, hasLegalInfo: true,
  };

  // ⚠️ Logo, sports, terrains et informations légales sont du ressort du WIZARD. Les répéter ici
  // faisait deux systèmes de progression rivaux, tous deux nommés « guide de démarrage ».
  it('ne reprend aucun jalon du wizard', () => {
    const keys = buildChecklist(full).map((i) => i.key);
    for (const k of ['club', 'logo', 'sports', 'courts', 'legal']) expect(keys).not.toContain(k);
  });

  // ⚠️ Quatre jalons ATTEIGNABLES : la liste à 9 ne tombait jamais à 9/9 pour un club sans
  // Stripe, sans carnets et sans tournoi — elle restait à demeure ou se masquait à vie.
  it('quatre jalons, tous faisables, dans l’ordre d’affichage', () => {
    const items = buildChecklist(full);
    expect(items.map((i) => i.key)).toEqual(['page', 'offers', 'stripe', 'event']);
    expect(checklistProgress(items)).toEqual({ done: 4, total: 4 });
  });

  it('href vers la bonne page admin', () => {
    const byKey = Object.fromEntries(buildChecklist(full).map((i) => [i.key, i]));
    expect(byKey.page.href).toBe('/admin/club');
    expect(byKey.offers.href).toBe('/admin/packages');
    expect(byKey.stripe.href).toBe('/admin/payments');
    expect(byKey.event.href).toBe('/admin/events');
  });

  it('dérive chaque jalon de son état', () => {
    const items = buildChecklist({
      hasLogo: true, sportsCount: 1, resourcesCount: 1, hasPresentation: false,
      stripeStatus: 'PENDING', offersCount: 0, eventsCount: 0, hasLegalInfo: true,
    });
    expect(items.every((i) => !i.done)).toBe(true);
  });

  it('Stripe PENDING ne suffit pas', () => {
    expect(buildChecklist({ ...full, stripeStatus: 'PENDING' }).find((i) => i.key === 'stripe')!.done).toBe(false);
  });

  // ⚠️ C'est ce jalon qui empêche « Configurer plus tard → » d'être un cul-de-sac, sans jamais
  // recréer de recouvrement : soit le wizard est inachevé et UNE ligne y renvoie, soit il est
  // fini et elle s'efface.
  it('ajoute en TÊTE un retour au wizard tant qu’il est inachevé', () => {
    for (const partial of [
      { hasLogo: false }, { sportsCount: 0 }, { resourcesCount: 0 }, { hasLegalInfo: false },
    ]) {
      const items = buildChecklist({ ...full, ...partial });
      expect(items[0]).toMatchObject({ key: 'wizard', done: false, href: '/admin/onboarding' });
      expect(items).toHaveLength(5);
    }
  });

  it('…et le retire dès que le wizard est fini', () => {
    expect(buildChecklist(full).map((i) => i.key)).not.toContain('wizard');
  });
});

describe('resourceNames', () => {
  it('capitalise le noun et numérote à partir de l’existant', () => {
    expect(resourceNames('piste', 0, 2)).toEqual(['Piste 1', 'Piste 2']);
    expect(resourceNames('piste', 4, 3)).toEqual(['Piste 5', 'Piste 6', 'Piste 7']);
    expect(resourceNames('terrain', 0, 1)).toEqual(['Terrain 1']);
    expect(resourceNames('piste', 2, 0)).toEqual([]);
  });
});

describe('pluralNoun', () => {
  it('singulier ≤ 1, pluriel naïf en s au-delà', () => {
    expect(pluralNoun('piste', 1)).toBe('piste');
    expect(pluralNoun('piste', 4)).toBe('pistes');
    expect(pluralNoun('terrain', 0)).toBe('terrain');
    expect(pluralNoun('court', 2)).toBe('courts');
  });
});

describe('presets & constantes', () => {
  it('BOOKING_PRESETS : abonnés = 2× public', () => {
    expect(BOOKING_PRESETS.map((p) => p.publicDays)).toEqual([7, 14, 30]);
    BOOKING_PRESETS.forEach((p) => expect(p.memberDays).toBe(p.publicDays * 2));
  });
  it('CANCEL_PRESETS : 0 / 4 / 24 h', () => {
    expect(CANCEL_PRESETS.map((p) => p.hours)).toEqual([0, 4, 24]);
  });
  it('STEP_ORDER : 6 étapes, le socle légal AVANT la mise en ligne', () => {
    expect(STEP_ORDER).toEqual(['identity', 'sports', 'courts', 'rules', 'legal', 'launch']);
    // ⚠️ L'ordre n'est pas cosmétique : c'est `legal` qui rend vraie la promesse « en ligne »
    // de `launch`. Placée après, elle ne servirait plus à rien.
    expect(STEP_ORDER.indexOf('legal')).toBeLessThan(STEP_ORDER.indexOf('launch'));
  });
  it('clé localStorage par club', () => {
    expect(ONBOARDING_HIDDEN_KEY('c1')).toBe('palova:onboarding-hidden:c1');
  });
});

import {
  monthLabel, monthRange, methodLabel, fmtAmount,
  shiftMonth, splitMethodFamilies, dailyAverageCents, dayLabel, deltaPercent,
} from '@/lib/caisse/accounting';

describe('deltaPercent', () => {
  it('compare deux périodes', () => {
    expect(deltaPercent(12000, 10000)).toBe(20);
    expect(deltaPercent(8000, 10000)).toBe(-20);
    expect(deltaPercent(10000, 10000)).toBe(0);
  });

  // ⚠️ « +100 % » sur un mois précédent vide ne veut rien dire, et « +0 % » serait un mensonge :
  // la page doit alors n'écrire AUCUN pourcentage.
  it('refuse de comparer à un mois vide', () => {
    expect(deltaPercent(12000, 0)).toBeNull();
    expect(deltaPercent(0, 0)).toBeNull();
  });
});

describe('shiftMonth', () => {
  it('avance et recule dans le même mois d’année', () => {
    expect(shiftMonth(2026, 6, 1)).toEqual({ year: 2026, month: 7 });
    expect(shiftMonth(2026, 6, -1)).toEqual({ year: 2026, month: 5 });
  });

  it('franchit le passage d’année dans les deux sens', () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
  });

  it('franchit plusieurs années', () => {
    expect(shiftMonth(2026, 3, -15)).toEqual({ year: 2024, month: 12 });
  });
});

describe('splitMethodFamilies', () => {
  // ⚠️ Le cœur métier de la page : ce qui est ARGENT et ce qui ne l'est pas. Les mêler faisait
  // annoncer 292 € au-dessus d'une liste qui en totalisait 490 (constaté le 2026-08-10).
  it('sépare l’argent du prépayé, et totalise le prépayé', () => {
    const out = splitMethodFamilies({
      CASH: '20.00', CARD: '30.00', PACK_CREDIT: '25.00', SUBSCRIPTION: '15.00',
    });
    expect(out.money).toEqual({ CASH: '20.00', CARD: '30.00' });
    expect(out.prepaid).toEqual({ PACK_CREDIT: '25.00', SUBSCRIPTION: '15.00' });
    expect(out.prepaidCents).toBe(4000);
  });

  it('un mois sans prépayé rend un prépayé vide, pas absent', () => {
    const out = splitMethodFamilies({ CASH: '10.00' });
    expect(out.prepaid).toEqual({});
    expect(out.prepaidCents).toBe(0);
  });
});

describe('dailyAverageCents', () => {
  // Rapportée aux jours QUI ONT BOUGÉ : sur un mois en cours, diviser par 30 afficherait un
  // club deux fois moins actif qu'il ne l'est.
  it('rapporte l’encaissé aux jours d’activité', () => {
    const byDay = [{ date: '2026-06-01', net: '40.00' }, { date: '2026-06-03', net: '60.00' }];
    expect(dailyAverageCents(byDay, 10000)).toBe(5000);
  });

  it('un mois muet n’a pas de moyenne, et n’affiche pas 0', () => {
    expect(dailyAverageCents([], 0)).toBeNull();
  });
});

describe('dayLabel', () => {
  it('rend une date française, jamais « 08-02 »', () => {
    expect(dayLabel('2026-08-02')).toBe('02/08');
  });
});

describe('monthLabel', () => {
  it('contient l\'année', () => {
    expect(monthLabel(2026, 6)).toContain('2026');
  });

  it('contient le mois en français', () => {
    const label = monthLabel(2026, 6);
    expect(label.toLowerCase()).toContain('juin');
  });

  // ⚠️ La capitale est posée sur la PREMIÈRE lettre seulement. Un `textTransform: 'capitalize'`
  // chez l'appelant capitaliserait chaque mot de la phrase qui porte le libellé — la ligne du
  // hero écrivait « Septembre 2026 · 22 Encaissements ».
  it('porte sa capitale, sur la première lettre seulement', () => {
    expect(monthLabel(2026, 9)).toBe('Septembre 2026');
    expect(monthLabel(2026, 6)).toBe('Juin 2026');
  });

  it('fonctionne pour janvier', () => {
    const label = monthLabel(2025, 1);
    expect(label).toContain('2025');
    expect(label.toLowerCase()).toContain('janvier');
  });

  it('fonctionne pour décembre', () => {
    const label = monthLabel(2024, 12);
    expect(label).toContain('2024');
    expect(label.toLowerCase()).toContain('décembre');
  });
});

describe('monthRange', () => {
  it('renvoie le premier et dernier jour de juin 2026', () => {
    expect(monthRange(2026, 6)).toEqual({ from: '2026-06-01', to: '2026-06-30' });
  });

  it('gère les mois à 31 jours', () => {
    expect(monthRange(2026, 1)).toEqual({ from: '2026-01-01', to: '2026-01-31' });
  });

  it('gère février (non bissextile)', () => {
    expect(monthRange(2025, 2)).toEqual({ from: '2025-02-01', to: '2025-02-28' });
  });

  it('gère février bissextile', () => {
    expect(monthRange(2024, 2)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
  });
});

describe('methodLabel', () => {
  it('traduit CASH', () => {
    expect(methodLabel('CASH')).toBe('Espèces');
  });

  it('renvoie la clé brute si inconnue', () => {
    expect(methodLabel('UNKNOWN_METHOD')).toBe('UNKNOWN_METHOD');
  });

  it('traduit SUBSCRIPTION (couverture abonnement auto)', () => {
    expect(methodLabel('SUBSCRIPTION')).toBe('Abonnement (auto)');
  });
});

describe('fmtAmount', () => {
  it('formate un montant entier', () => {
    expect(fmtAmount('52.00')).toBe('52 €');
  });

  it('formate un montant décimal', () => {
    expect(fmtAmount('13.50')).toBe('13,50 €');
  });
});

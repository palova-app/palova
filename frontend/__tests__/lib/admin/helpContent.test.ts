import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  concerns, roleBadge, filterHelp, canFollowLink,
  HELP_ENTRIES, HELP_CATEGORIES, type HelpEntry,
} from '@/lib/admin/helpContent';

const ROOT = join(__dirname, '..', '..', '..');

const e = (over: Partial<HelpEntry>): HelpEntry => ({
  id: 'x', category: 'Démarrer & rôles', question: 'Q ?', answer: 'R.', roles: ['staff'], ...over,
});

describe('concerns — hiérarchie owner ⊇ admin ⊇ staff', () => {
  it('remonte la hiérarchie : une entrée staff concerne aussi admin et gérant', () => {
    const entry = e({ roles: ['staff'] });
    expect(concerns(entry, 'staff')).toBe(true);
    expect(concerns(entry, 'admin')).toBe(true);
    expect(concerns(entry, 'owner')).toBe(true);
  });

  it('ne descend pas : une entrée gérant ne concerne ni admin ni staff', () => {
    const entry = e({ roles: ['owner'] });
    expect(concerns(entry, 'owner')).toBe(true);
    expect(concerns(entry, 'admin')).toBe(false);
    expect(concerns(entry, 'staff')).toBe(false);
  });

  it('coach et J/A sont des facettes hors hiérarchie : le gérant ne les contient pas', () => {
    expect(concerns(e({ roles: ['coach'] }), 'coach')).toBe(true);
    expect(concerns(e({ roles: ['coach'] }), 'owner')).toBe(false);
    expect(concerns(e({ roles: ['referee'] }), 'admin')).toBe(false);
  });

  it('« Tout voir » ne filtre rien', () => {
    expect(concerns(e({ roles: ['owner'] }), 'all')).toBe(true);
    expect(concerns(e({ roles: ['coach'] }), 'all')).toBe(true);
  });
});

describe('roleBadge', () => {
  it('nomme le rang minimal, pas la liste étendue', () => {
    expect(roleBadge(e({ roles: ['staff'] }))).toBe('Staff+');
    expect(roleBadge(e({ roles: ['admin'] }))).toBe('Admin+');
    expect(roleBadge(e({ roles: ['owner'] }))).toBe('Gérant');
  });

  it('nomme les facettes, et les combine au rang', () => {
    expect(roleBadge(e({ roles: ['coach'] }))).toBe('Coach');
    expect(roleBadge(e({ roles: ['referee'] }))).toBe('J/A');
    expect(roleBadge(e({ roles: ['player'] }))).toBe('Adhérent');
    expect(roleBadge(e({ roles: ['staff', 'referee'] }))).toBe('Staff+ · J/A');
  });
});

describe('filterHelp', () => {
  const entries = [
    e({ id: 'a', roles: ['owner'], question: 'Abonnement Palova ?' }),
    e({ id: 'b', roles: ['staff'], question: 'Déplacer une réservation ?' }),
  ];

  it('filtre par rôle', () => {
    expect(filterHelp(entries, { role: 'staff', query: '' }).map((x) => x.id)).toEqual(['b']);
  });

  it('cherche sans tenir compte des accents ni de la casse', () => {
    expect(filterHelp(entries, { role: 'all', query: 'RESERVATION' }).map((x) => x.id)).toEqual(['b']);
  });

  it('cherche aussi dans la réponse', () => {
    const withBody = [e({ id: 'd', answer: 'Ouvrez **Réglages → Caisse & paiement**.' })];
    expect(filterHelp(withBody, { role: 'all', query: 'caisse' }).map((x) => x.id)).toEqual(['d']);
  });

  it('combine rôle et recherche', () => {
    expect(filterHelp(entries, { role: 'staff', query: 'abonnement' })).toEqual([]);
  });
});

describe('canFollowLink', () => {
  it('exige le rang de l’entrée pour un lien /admin', () => {
    const entry = e({ roles: ['admin'], link: { href: '/admin/settings', label: 'Ouvrir Réglages' } });
    expect(canFollowLink(entry, 'STAFF')).toBe(false);
    expect(canFollowLink(entry, 'ADMIN')).toBe(true);
    expect(canFollowLink(entry, 'OWNER')).toBe(true);
  });

  it('laisse passer un lien hors /admin pour n’importe qui, même sans rôle staff', () => {
    const entry = e({ roles: ['player'], link: { href: '/parties', label: 'Voir les parties' } });
    expect(canFollowLink(entry, null)).toBe(true);
  });

  it('est faux quand l’entrée n’a pas de lien', () => {
    expect(canFollowLink(e({}), 'OWNER')).toBe(false);
  });
});

// Rang exigé par chaque route du back-office, relevé dans app/admin/layout.tsx (visibilité
// des entrées) et dans les gardes de page. ⚠️ Mettre à jour ici quand une route change de camp.
const ADMIN_ROUTE_GATES: Record<string, 'staff' | 'admin' | 'owner'> = {
  '/admin': 'staff',
  '/admin/planning': 'staff',
  '/admin/encaissement': 'staff',
  '/admin/caisse': 'staff',
  '/admin/tournaments': 'staff',
  '/admin/events': 'staff',
  '/admin/members': 'staff',
  '/admin/club': 'staff',
  '/admin/broadcast': 'staff',
  '/admin/support': 'staff',
  '/admin/moderation': 'admin',
  '/admin/packages': 'admin',
  '/admin/comptabilite': 'admin',
  '/admin/billing': 'admin',
  '/admin/courts': 'admin',
  '/admin/pages': 'admin',
  '/admin/settings': 'admin',
  '/admin/onboarding': 'admin',
  '/admin/payments': 'owner',
};
const RANK = { staff: 1, admin: 2, owner: 3 } as const;

describe('intégrité du contenu d’aide', () => {
  it('a des ids uniques', () => {
    const ids = HELP_ENTRIES.map((e) => e.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('n’a que des rubriques déclarées, et aucune rubrique vide', () => {
    for (const e of HELP_ENTRIES) expect(HELP_CATEGORIES).toContain(e.category);
    for (const cat of HELP_CATEGORIES) {
      expect([cat, HELP_ENTRIES.some((e) => e.category === cat)]).toEqual([cat, true]);
    }
  });

  it('a des rôles et un corps non vides', () => {
    for (const e of HELP_ENTRIES) {
      expect([e.id, e.roles.length > 0]).toEqual([e.id, true]);
      expect([e.id, e.answer.trim().length > 0]).toEqual([e.id, true]);
      expect([e.id, e.question.trim().endsWith('?')]).toEqual([e.id, true]);
    }
  });
});

describe('les liens ne mentent pas', () => {
  it('ne propose jamais une page que le rôle de l’entrée ne peut pas ouvrir', () => {
    for (const e of HELP_ENTRIES) {
      const href = e.link?.href;
      if (!href || !href.startsWith('/admin')) continue;
      const route = href.split('?')[0];
      const gate = ADMIN_ROUTE_GATES[route];
      expect([e.id, route, gate !== undefined]).toEqual([e.id, route, true]);
      const need = Math.min(...e.roles.map((r) => (RANK as Record<string, number>)[r] ?? 99));
      expect([e.id, route, need >= RANK[gate!]]).toEqual([e.id, route, true]);
    }
  });

  it('ne pointe que des routes qui existent', () => {
    for (const e of HELP_ENTRIES) {
      const href = e.link?.href;
      if (!href) continue;
      const path = href.split('?')[0].split('#')[0];
      const page = join(ROOT, 'app', path.replace(/^\//, ''), 'page.tsx');
      expect([e.id, path, existsSync(page)]).toEqual([e.id, path, true]);
    }
  });
});

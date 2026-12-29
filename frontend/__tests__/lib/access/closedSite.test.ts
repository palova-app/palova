import { closedTexts, closedTemplate, CLOSED_REASONS, CLOSED_TEMPLATES } from '@/lib/access/closedSite';

describe('closedSite — registre des motifs', () => {
  it('chaque motif porte une pastille et un message non vides', () => {
    for (const r of CLOSED_REASONS) {
      expect(CLOSED_TEMPLATES[r].badge.trim().length).toBeGreaterThan(0);
      expect(CLOSED_TEMPLATES[r].message.trim().length).toBeGreaterThan(0);
    }
  });

  // ⚠️ Catalogue FERMÉ : un payload d'une version ultérieure ne doit pas rendre une page muette.
  it('un motif inconnu retombe sur COMING_SOON', () => {
    expect(closedTemplate('ZZZ')).toBe(CLOSED_TEMPLATES.COMING_SOON);
    expect(closedTemplate(null)).toBe(CLOSED_TEMPLATES.COMING_SOON);
  });

  it('les textes du club l’emportent sur ceux du motif', () => {
    expect(closedTexts({ closedReason: 'MAINTENANCE', closedBadge: 'Fermé', closedMessage: 'Appelez-nous' }))
      .toEqual({ badge: 'Fermé', message: 'Appelez-nous' });
  });

  // ⚠️ Vide = le texte du motif, JAMAIS une pastille blanche : un club qui efface son message
  // retombe sur le modèle, il ne publie pas une page muette.
  it('un texte vide ou blanc retombe sur le modèle', () => {
    expect(closedTexts({ closedReason: 'MAINTENANCE', closedBadge: '  ', closedMessage: null }))
      .toEqual({ badge: CLOSED_TEMPLATES.MAINTENANCE.badge, message: CLOSED_TEMPLATES.MAINTENANCE.message });
  });

  it('un club d’avant ce lot (aucun champ) annonce l’ouverture prochaine', () => {
    expect(closedTexts({})).toEqual({
      badge: CLOSED_TEMPLATES.COMING_SOON.badge, message: CLOSED_TEMPLATES.COMING_SOON.message,
    });
  });
});

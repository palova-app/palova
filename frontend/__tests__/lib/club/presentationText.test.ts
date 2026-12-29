import { parsePresentation } from '../../../lib/club/presentationText';

describe('parsePresentation', () => {
  it('rien à afficher pour un texte vide', () => {
    expect(parsePresentation(null)).toEqual([]);
    expect(parsePresentation('  \n ')).toEqual([]);
  });

  it('le premier paragraphe est l\'accroche, les suivants des paragraphes', () => {
    expect(parsePresentation('Bienvenue au club.\n\nOuvert à tous.')).toEqual([
      { type: 'lead', text: 'Bienvenue au club.' },
      { type: 'paragraph', text: 'Ouvert à tous.' },
    ]);
  });

  it('une ligne courte sans ponctuation finale est un intertitre', () => {
    expect(parsePresentation('Bienvenue.\n\nL\'équipe\n\nUn texte.')).toEqual([
      { type: 'lead', text: 'Bienvenue.' },
      { type: 'heading', text: 'L\'équipe' },
      { type: 'paragraph', text: 'Un texte.' },
    ]);
  });

  it('des lignes à tiret forment une liste, collées ou non à leur intertitre', () => {
    expect(parsePresentation('Bienvenue.\n\nL\'équipe\n- Vincent, président\n- Nans, secrétaire')).toEqual([
      { type: 'lead', text: 'Bienvenue.' },
      { type: 'heading', text: 'L\'équipe' },
      { type: 'list', items: ['Vincent, président', 'Nans, secrétaire'] },
    ]);
    expect(parsePresentation('• Un\n• Deux')).toEqual([{ type: 'list', items: ['Un', 'Deux'] }]);
  });

  it('un texte d\'une seule phrase ponctuée reste une accroche, pas un intertitre', () => {
    expect(parsePresentation('Le club du village.')).toEqual([{ type: 'lead', text: 'Le club du village.' }]);
  });

  it('un intertitre en tête n\'empêche pas l\'accroche d\'être le premier TEXTE', () => {
    const blocks = parsePresentation('Notre club\n\nNé en 1980.\n\nDeux courts.');
    expect(blocks[0]).toEqual({ type: 'heading', text: 'Notre club' });
    expect(blocks[1]).toEqual({ type: 'lead', text: 'Né en 1980.' });
    expect(blocks[2].type).toBe('paragraph');
  });
});

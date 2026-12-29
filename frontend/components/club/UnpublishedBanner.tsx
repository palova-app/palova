'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';

/**
 * Tant que le club n'a pas publié son site, ceux qui le voient doivent savoir qu'ils sont seuls
 * à le voir.
 *
 * ⚠️ C'est la leçon des confettis du 2026-08-03 (`19e55982`) : l'assistant annonçait « en
 * ligne », le gérant faisait le tour de son club-house et repartait persuadé d'être visible.
 * Le bandeau vit donc sur TOUT le site du club, pas seulement dans `/admin` comme `LegalBanner`
 * — c'est en visitant sa vitrine que le gérant se croit publié.
 *
 * ⚠️ `badge` non nul est le SEUL critère, et il vaut « le site est fermé ET le lecteur est de
 * l'équipe » : le layout ne le calcule que sur `gate.insider === true`, qui n'existe pas sur un
 * club publié. Le composant n'interroge donc plus `useClub` — c'est ce qui a permis de fermer
 * un trou d'origine : monté dans le layout racine, il s'affichait aussi à un simple adhérent
 * sur `/me/*`, avec un bouton « Publier mon site » qu'il ne pouvait pas actionner.
 */
export function UnpublishedBanner({ badge }: { badge: string | null }) {
  const { th } = useTheme();
  if (!badge) return null;

  const accent = ACCENTS.apricot;
  return (
    <div role="status" style={{
      display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
      background: `${accent}1f`, borderBottom: `1px solid ${accent}55`,
      padding: '10px 18px',
    }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, flex: 1, minWidth: 220 }}>
        Votre site n’est pas publié — <strong>vous seul le voyez</strong>. Vos visiteurs et vos
        membres arrivent sur une page «&nbsp;{badge}&nbsp;».
      </span>
      <a href="/admin/settings?tab=visibilite" style={{
        background: accent, color: inkOn(accent), borderRadius: 9,
        padding: '8px 14px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 800,
        textDecoration: 'none', whiteSpace: 'nowrap',
      }}>
        Publier mon site
      </a>
    </div>
  );
}

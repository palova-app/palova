'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { api, ClubPageKind } from '@/lib/api';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Markdown } from '@/components/ui/Markdown';
import { UpdatedAt } from './ContentShell';

type State =
  | { kind: 'loading' }
  | { kind: 'club'; body: string; updatedAt: string | null; isFallback: boolean }
  | { kind: 'platform'; body: string }
  | { kind: 'empty' };

/**
 * Page de contenu (CGV, mentions, confidentialité, offres) :
 * - sur un sous-domaine club → contenu publié du club (sinon état « à venir ») ;
 * - sur la plateforme → contenu statique Palova fourni en repli.
 *
 * `emptyFallback` remplace l'état « à venir » quand la page porte déjà autre chose : sur
 * /offres, les formules du club s'affichent même sans texte éditorial publié — annoncer
 * « pas encore disponible » au-dessus d'un catalogue d'abonnements serait faux.
 */
export function ClubPageView({ pageKind, platformBody, emptyFallback }: {
  pageKind: ClubPageKind;
  platformBody: string;
  emptyFallback?: ReactNode;
}) {
  const { slug } = useClub();
  const { th } = useTheme();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    if (!slug) { setState({ kind: 'platform', body: platformBody }); return; }
    let cancelled = false;
    setState({ kind: 'loading' });
    api.getClubPage(slug, pageKind)
      .then((p) => { if (!cancelled) setState({ kind: 'club', body: p.bodyMarkdown, updatedAt: p.updatedAt, isFallback: p.isFallback === true }); })
      .catch(() => { if (!cancelled) setState({ kind: 'empty' }); });
    return () => { cancelled = true; };
  }, [slug, pageKind, platformBody]);

  if (state.kind === 'loading') {
    return <p style={{ color: th.textFaint }}>Chargement…</p>;
  }
  if (state.kind === 'empty') {
    if (emptyFallback !== undefined) return <>{emptyFallback}</>;
    return (
      <div style={{ background: th.surface, border: `1px solid ${th.line}`, borderRadius: 16, padding: 24 }}>
        <p style={{ color: th.textMute, margin: 0 }}>Cette page n'est pas encore disponible. Revenez bientôt !</p>
      </div>
    );
  }
  return (
    <>
      {state.kind === 'club' && state.isFallback && (
        state.body.includes('détient les données d\'identification') ? (
          <p style={{ background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 10,
            padding: '8px 12px', fontSize: 12.5, color: th.textMute, margin: '0 0 14px' }}>
            Ce club n&apos;a pas encore publié cette page — informations de l&apos;hébergeur ci-dessous.
          </p>
        ) : (
          <p style={{ background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 10,
            padding: '8px 12px', fontSize: 12.5, color: th.textMute, margin: '0 0 14px' }}>
            Document type fourni par Palova, rendu avec les coordonnées du club — le club peut le
            personnaliser à tout moment.
          </p>
        )
      )}
      {state.kind === 'club' && !state.isFallback && <UpdatedAt iso={state.updatedAt} />}
      <Markdown>{state.body}</Markdown>
    </>
  );
}

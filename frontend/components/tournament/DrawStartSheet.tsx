'use client';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { Btn } from '@/components/ui/atoms';
import type { DrawMatch } from '@/lib/api';
import { formatShort, type ScoreFormatKey } from '@/lib/tournament/scoreFormat';
import { notionInk, notionWash, onTint, signatureMark } from '@/lib/tournament/tournamentTheme';
import { useTournoiTints } from './TournoiPaletteProvider';

/**
 * Feuille de lancement d'un match — le MÊME chrome que la feuille de score (`DrawScoreSheet`) :
 * filet de signature, en-tête « où l'on est », carte des deux binômes, gestes en pied.
 * Elle remplaçait un `ConfirmDialog` générique, seule modale du cockpit à l'ancien langage.
 *
 * Le terrain se tape OU se choisit parmi ceux déjà utilisés dans l'épreuve (`courts`) ; un
 * terrain qui porte déjà un match en cours est marqué, jamais interdit (le J/A sait mieux).
 */
export function DrawStartSheet({ match, scoreFormat, courts, busyCourts, announce = false, onConfirm, onClose }: {
  /** Annoncer le terrain d'un match à suivre, sans le lancer. */
  announce?: boolean;
  match: DrawMatch;
  scoreFormat: ScoreFormatKey;
  courts: string[];
  busyCourts: Set<string>;
  onConfirm: (court: string | null) => void;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const isDesktop = useIsDesktop();
  const veil = useOverlayClose(onClose);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // ⚠️ Le champ part VIDE à chaque ouverture : pré-remplir le terrain du match précédent
  // envoyait le suivant sur un court déjà occupé. Les pastilles proposent les terrains connus.
  // Seule exception : le terrain déjà ANNONCÉ pour CE match.
  const announced = match.courtLabel ?? '';
  const [court, onCourtChange] = useState(announced);

  const sig = tints.signature;
  const mark = signatureMark(th.mode, sig);
  const markInk = onTint(mark);
  const sigInk = notionInk(th.mode, sig);

  const confirmRef = useRef(() => {});
  // Annoncer sans terrain ne veut rien dire — sauf pour RETIRER une annonce.
  const canConfirm = !announce || court.trim() !== announced;
  confirmRef.current = () => { if (canConfirm) onConfirm(court.trim() || null); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') confirmRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (isDesktop) inputRef.current?.focus();
  }, [isDesktop]);

  const teamName = (t: DrawMatch['teamA']) => (t ? t.players.join(' / ') : '—');
  const current = court.trim();

  const pill = (bg: string, color: string): CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, height: 26, padding: '0 10px', borderRadius: 999,
    background: bg, color, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
  });

  return (
    <div role="dialog" aria-modal="true" aria-label={`${announce ? 'Annoncer' : 'Lancer'} : ${teamName(match.teamA)} contre ${teamName(match.teamB)}`}
      style={{
        position: 'fixed', inset: 0, zIndex: 70, display: 'flex',
        alignItems: isDesktop ? 'center' : 'flex-end', justifyContent: 'center',
        background: 'rgba(8,14,24,.45)', backdropFilter: 'blur(3px)', animation: 'sp-fade .2s ease',
      }}
      {...veil}>
      <div onClick={(e) => e.stopPropagation()} style={{
        position: 'relative', overflow: 'hidden', boxSizing: 'border-box',
        background: th.bg, borderRadius: isDesktop ? 22 : '22px 22px 0 0',
        boxShadow: '0 24px 70px rgba(8,14,24,.35)',
        padding: isDesktop ? '22px 24px 22px' : '10px 18px calc(18px + env(safe-area-inset-bottom))',
        width: '100%', maxWidth: isDesktop ? 520 : '100%', maxHeight: '92dvh', overflowY: 'auto',
        display: 'flex', flexDirection: 'column', gap: 16,
        animation: isDesktop ? 'sp-fade .2s ease' : 'sp-sheet-in .3s cubic-bezier(.2,.8,.2,1)',
      }}>
        <div aria-hidden style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: mark }} />
        {!isDesktop && (
          <div aria-hidden style={{ width: 36, height: 4, borderRadius: 999, background: th.lineStrong, margin: '2px auto 0' }} />
        )}

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: sigInk }}>{match.label}</div>
            <div style={{ fontFamily: th.fontUI, fontSize: 22, fontWeight: 700, letterSpacing: -0.4, color: th.text, marginTop: 2 }}>
              {announce ? 'À suivre sur quel terrain ?' : 'Lancer ce match ?'}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer" style={{
            width: 36, height: 36, borderRadius: 999, border: 'none', cursor: 'pointer', flexShrink: 0,
            background: th.surface2, color: th.textMute, fontSize: 18, lineHeight: 1,
          }}>✕</button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: -6 }}>
          <span style={pill(notionWash(th.mode, sig, 0.14, th.bg), sigInk)}>{formatShort(scoreFormat)}</span>
        </div>

        {/* Qui joue : les deux binômes, face à face. */}
        <div style={{ borderRadius: 16, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: '4px 14px' }}>
          {[match.teamA, match.teamB].map((t, i) => (
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0',
              borderTop: i === 1 ? `1px solid ${th.line}` : undefined,
            }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {t?.seed != null && <div style={{ marginBottom: 2 }}><SeedBadge seed={t.seed} size={10.5} /></div>}
                {(t ? t.players : ['—']).map((p) => (
                  <div key={p} style={{
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    fontFamily: th.fontUI, fontSize: 14.5, lineHeight: 1.3, fontWeight: 600, color: th.text,
                  }}>{p}</div>
                ))}
              </div>
              <span style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 600, color: th.textFaint }}>Éq. {i + 1}</span>
            </div>
          ))}
        </div>

        {/* Où : un champ tapable + les terrains déjà utilisés dans l'épreuve. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label htmlFor="draw-start-court" style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
            Sur quel terrain ?
          </label>
          <input id="draw-start-court" ref={inputRef} value={court} onChange={(e) => onCourtChange(e.target.value)}
            aria-label="Terrain" placeholder="ex. Court 2" autoComplete="off" enterKeyHint="go"
            style={{
              width: '100%', height: 48, boxSizing: 'border-box', borderRadius: 12, border: 'none', outline: 'none',
              padding: '0 14px', background: th.surface, color: th.text,
              boxShadow: current ? `0 0 0 2px ${mark}` : `inset 0 0 0 1px ${th.line}`,
              fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, transition: 'box-shadow .15s',
            }} />
          {courts.length > 0 && (
            <div role="group" aria-label="Terrains de l'épreuve" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {courts.map((c) => {
                const on = c === current;
                const busy = busyCourts.has(c);
                return (
                  <button key={c} type="button" onClick={() => onCourtChange(c)} aria-pressed={on}
                    style={{
                      height: 36, padding: '0 12px', borderRadius: 999, border: 'none', cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      background: on ? mark : th.surface2, color: on ? markInk : th.text,
                      boxShadow: on ? 'none' : `inset 0 0 0 1px ${th.line}`,
                      fontFamily: th.fontUI, fontSize: 13, fontWeight: 600,
                    }}>
                    {c}
                    {busy && (
                      <span style={{ fontSize: 11, fontWeight: 600, color: on ? markInk : notionInk(th.mode, tints.live) }}>· occupé</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
            {announce
              ? 'Affiché sur l’écran de salle et sur la page des joueurs. Le match n’est pas lancé. Videz le champ pour retirer l’annonce.'
              : 'Le match passera « en cours » avec son chrono. Terrain facultatif.'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant="surface" onClick={onClose} style={{ flex: '0 0 auto', padding: '0 20px' }}>Retour</Btn>
          <Btn variant="primary" full disabled={!canConfirm} onClick={() => onConfirm(current || null)}>
            {announce ? (current || !announced ? 'Annoncer' : 'Retirer l’annonce') : current ? `Lancer sur ${current}` : 'Lancer le match'}
          </Btn>
        </div>
      </div>
    </div>
  );
}

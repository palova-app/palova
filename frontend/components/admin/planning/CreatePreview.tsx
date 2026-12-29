'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { fromMinutes } from '@/lib/admin/planningTime';
import { blend, inkOn } from '@/lib/theme/theme';

export interface PreviewBusy {
  id: string;
  startMin: number;
  endMin: number;
  label: string;
}

export interface CreatePreviewProps {
  courtName: string;
  /** Fenêtre affichée, en minutes depuis minuit. */
  fromMin: number;
  toMin: number;
  busy: PreviewBusy[];
  startMin: number;
  endMin: number;
  clash: boolean;
  /** Libellé de durée du nouveau créneau (« 1h30 ») — l'aperçu ne redit pas « début → fin ». */
  durationLabel: string;
  heightPx?: number;
}

/**
 * Le créneau à sa place sur le planning, voisins compris : on voit ce qu'on colle contre quoi,
 * ce qu'un simple récapitulatif texte ne montre pas.
 *
 * ⚠️ Géométrie ANALYTIQUE (px = (minute − début) × échelle), jamais mesurée : pas de
 * `ResizeObserver`, donc rien à recaler.
 */
export function CreatePreview({
  courtName, fromMin, toMin, busy, startMin, endMin, clash, durationLabel, heightPx = 250,
}: CreatePreviewProps) {
  const { th } = useTheme();
  const span = Math.max(1, toMin - fromMin);
  const ppm = heightPx / span;
  const top = (m: number) => Math.max(0, (Math.max(m, fromMin) - fromMin) * ppm);
  const height = (a: number, b: number) =>
    Math.max(14, (Math.min(b, toMin) - Math.max(a, fromMin)) * ppm - 2);

  // Repères horaires : toutes les 2 h dans la fenêtre, arrondis à l'heure pleine.
  const marks: number[] = [];
  for (let h = Math.ceil(fromMin / 60); h * 60 <= toMin; h += 2) marks.push(h);

  // Filets d'heure, eux à CHAQUE heure : sans eux, un terrain libre n'est qu'un rectangle beige
  // vide — on ne reconnaît pas un planning, donc le bloc bleu ne se situe par rapport à rien.
  const hourLines: number[] = [];
  for (let h = Math.ceil(fromMin / 60); h * 60 <= toMin; h += 1) hourLines.push(h);

  return (
    <div data-testid="create-preview">
      {/* ⚠️ Le nom du terrain est un TITRE, pas un calque posé dans le cadre : en calque, le
          bloc du nouveau créneau — qui commence souvent en haut de la fenêtre — l'effaçait. */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6, marginBottom: 7,
        fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text,
      }}>
        <span aria-hidden style={{ width: 7, height: 7, borderRadius: 2, background: th.accent }} />
        {courtName}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
      <div style={{ position: 'relative', width: 26, height: heightPx, flex: 'none' }}>
        {marks.map((h) => (
          <span key={h} style={{
            position: 'absolute', top: top(h * 60) - 5, right: 0,
            fontFamily: th.fontMono, fontSize: 10, color: th.textFaint, lineHeight: 1,
          }}>{String(h).padStart(2, '0')}h</span>
        ))}
      </div>

      <div
        style={{
          // ⚠️ Fond `surface2` et non `surface` : l'aperçu vit maintenant DANS une carte blanche,
          // où un cadre blanc sur blanc n'existait plus qu'en tant que filet.
          position: 'relative', flex: 1, height: heightPx, minWidth: 0,
          background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 12, overflow: 'hidden',
        }}
      >
        {hourLines.map((h) => (
          <div key={`grid-${h}`} aria-hidden style={{
            position: 'absolute', left: 0, right: 0, top: top(h * 60), height: 1,
            background: blend(th.text, th.surface2, 0.08),
          }} />
        ))}

        {busy.map((b) => (
          <div key={b.id} style={{
            position: 'absolute', left: 3, right: 3, top: top(b.startMin), height: height(b.startMin, b.endMin),
            borderRadius: 8, padding: '3px 6px', overflow: 'hidden',
            background: th.surface, border: `1px solid ${th.line}`,
            fontFamily: th.fontUI, fontSize: 10, color: th.textMute,
          }}>
            <b style={{
              display: 'block', color: th.text, fontWeight: 600,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>{b.label}</b>
            {fromMinutes(b.startMin)}
          </div>
        ))}

        {/* ⚠️ En conflit, le bloc ne prend que la MOITIÉ DROITE : la réservation qui gêne doit
            rester lisible dessous, c'est elle qu'on est venu identifier. Un simple décalage de
            quelques pixels la recouvrait entièrement. */}
        <div
          data-testid="create-preview-new"
          style={{
            position: 'absolute', left: clash ? '50%' : 3, right: 3,
            top: top(startMin), height: height(startMin, endMin),
            borderRadius: 8, padding: '3px 6px', zIndex: 3, overflow: 'hidden',
            // ⚠️ `th.danger` et non un rouge en dur : le coral du thème sombre n'est pas `#c0392b`.
            background: clash ? th.danger : th.accent, color: clash ? inkOn(th.danger) : th.onAccent,
            fontFamily: th.fontUI, fontSize: 10,
            boxShadow: `0 1px 3px ${blend(th.text, th.surface2, 0.18)}`,
          }}
        >
          <b style={{ display: 'block', fontWeight: 700 }}>{clash ? 'Conflit' : 'Nouveau'}</b>
          {fromMinutes(startMin)} · {durationLabel}
        </div>
      </div>
      </div>
    </div>
  );
}

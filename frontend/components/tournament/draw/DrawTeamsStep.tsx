'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SeedBadge } from '@/components/tournament/SeedBadge';
import type { DrawRegistrationRow, DrawWeightInput } from '@/lib/api';
import { figure, rowRule } from '@/lib/tournament/tournamentTheme';
import { DrawPanel } from './DrawShell';
import type { BracketPreview } from './DrawSettingsStep';

/**
 * Étape 02 — les binômes et leur poids, qui décide du placement des têtes de série.
 *
 * Le poids se CALCULE dès que les deux joueurs ont un classement (somme des points, cf.
 * `pairWeight` côté serveur) ; la saisie manuelle n'est là qu'en soupape, pour le binôme dont
 * un joueur n'est pas classé. Les deux ne coexistent jamais sur une même ligne : afficher un
 * champ modifiable à côté d'une valeur calculée laisse croire qu'on peut corriger le calcul.
 *
 * ⚠️ Le brouillon (`draft`) est local et ne part qu'à la SORTIE du champ : à chaque frappe,
 * l'enregistrement recalculerait tous les poids et réordonnerait la liste sous les doigts.
 */
export function DrawTeamsStep({ registrations, preview, onSave, onImport, readOnly = false }: {
  registrations: DrawRegistrationRow[];
  preview: BracketPreview | null;
  onSave: (row: DrawWeightInput) => void;
  /** Ouvre l'import du fichier d'inscriptions du club. */
  onImport?: () => void;
  /** Tableau lancé : les poids sont figés, la liste se relit sans champ. */
  readOnly?: boolean;
}) {
  const { th } = useTheme();
  // Clé `${regId}:captain` | `:partner` | `:manual`
  const [draft, setDraft] = useState<Record<string, string>>({});

  /** Entier positif ou vide (= « efface »). Toute autre saisie est ignorée, jamais envoyée. */
  const parse = (key: string): number | null | undefined => {
    const raw = (draft[key] ?? '').trim();
    if (raw === '') return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : undefined;
  };

  const savePoints = (regId: string, side: 'captain' | 'partner') => {
    const v = parse(`${regId}:${side}`);
    if (v === undefined) return;
    onSave({ regId, [side === 'captain' ? 'captainRankPoints' : 'partnerRankPoints']: v });
  };

  const saveWeight = (regId: string) => {
    const v = parse(`${regId}:manual`);
    if (v === undefined) return;
    onSave({ regId, seedWeight: v });
  };

  /**
   * Bornes de la jauge de poids — mêmes règles que la liste des paires côté joueur : une
   * colonne de nombres à quatre chiffres ne se compare pas à l'œil, c'est la LONGUEUR qui
   * montre d'un coup si le plateau est homogène. Normalisée entre la plus faible et la plus
   * forte du tableau, jamais sur un maximum absolu qui n'existe pas.
   */
  const weights = registrations.map((r) => r.seedWeight ?? 0).filter((w) => w > 0);
  const maxWeight = weights.length ? Math.max(...weights) : 0;
  const minWeight = weights.length ? Math.min(...weights) : 0;
  /** Jamais nulle, sinon la paire la plus faible n'a plus de jauge du tout. */
  const weightRatio = (w: number) => {
    if (maxWeight === 0) return 0;
    if (maxWeight === minWeight) return 1;
    return 0.2 + 0.8 * ((w - minWeight) / (maxWeight - minWeight));
  };

  return (
    <DrawPanel
      title={`Binômes · ${registrations.length}${preview && preview.byes > 0 ? ` · ${preview.byes} exemptés` : ''}`}
      /* ⚠️ L'import vit ICI, au titre de l'étape qui porte les binômes : c'est le premier geste
         d'un J/A qui reçoit le fichier du club, avant même de regarder les classements. */
      right={onImport && (
        <button type="button" onClick={onImport} className="pl-sheet-step"
          style={{
            border: 'none', background: 'transparent', padding: '2px 0', cursor: 'pointer',
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 550, color: th.textMute,
            textDecoration: 'underline', textUnderlineOffset: 3,
          }}>Importer un fichier</button>
      )}
    >
      <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '0 0 10px' }}>
        {readOnly
          ? 'Le tableau est lancé : les binômes et leurs poids sont figés. Les remplacements se font dans la gestion des binômes.'
          : 'Le classement de chaque joueur donne le poids de la paire, qui place les têtes de série. Sans classement, saisissez le poids à la main.'}
      </p>
      {registrations.length === 0 && (
        /* ⚠️ On DIT quoi faire : une étape « Binômes » vide, sans un mot, se lit comme une
           panne — et c'est justement l'écran où l'import prend tout son sens. */
        <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '0 0 6px', lineHeight: 1.5 }}>
          Aucun binôme pour l’instant. Importez le fichier d’inscriptions du club, ou attendez
          les inscriptions en ligne.
        </p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {registrations.map((r, i) => {
          const seeded = preview != null && i < preview.seedCount;
          const computed = r.captainRankPoints != null && r.partnerRankPoints != null;
          return (
            <div key={r.regId} style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '9px 0', ...rowRule(th, i === registrations.length - 1),
              // ⚠️ La rangée ne s'étire pas jusqu'au bord : sur un écran large, les noms et
              // leurs champs de classement se retrouvaient à 800 px l'un de l'autre.
              maxWidth: 520,
            }}>
              {/* ⚠️ **Le bloc PROTÉGÉ se voit d'un coup d'œil** — c'est la première chose qu'un
                  J/A vérifie avant de composer : aplat plein pour lui, lavis pour les autres.
                  Toutes les paires portent leur « TS n » (décision d'Emil du 2026-09-23). */}
              <span style={{ minWidth: 38, display: 'inline-flex', justifyContent: 'flex-end' }}>
                <SeedBadge seed={i + 1} strong={seeded} />
              </span>

              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
                {([['captain', r.captainName, r.captainRankPoints], ['partner', r.partnerName, r.partnerRankPoints]] as const).map(
                  ([side, name, pts]) => (
                    <div key={side} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{
                        // ⚠️ Colonne PLAFONNÉE : laissée libre de s'étirer, le nom poussait son
                        // champ de classement à 450 px de lui — on tapait un nombre sans plus
                        // voir de qui il s'agissait. Elle se rétrécit quand même sous 390 px.
                        flex: 1, minWidth: 0, maxWidth: 210,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text,
                      }}>{name}</span>
                      {readOnly ? (
                        <span style={{ ...figure(th, 13, 600), color: pts != null ? th.textMute : th.textFaint, minWidth: 72, textAlign: 'center' }}>
                          {pts != null ? `${pts} pts` : '—'}
                        </span>
                      ) : (
                      <input
                        type="number" min={0} inputMode="numeric" placeholder="pts"
                        aria-label={`Classement de ${name}`}
                        value={draft[`${r.regId}:${side}`] ?? (pts != null ? String(pts) : '')}
                        onChange={(e) => setDraft((d) => ({ ...d, [`${r.regId}:${side}`]: e.target.value }))}
                        onBlur={() => savePoints(r.regId, side)}
                        style={{
                          width: 72, height: 40, borderRadius: 10, border: `1px solid ${th.line}`,
                          background: th.surface, color: th.text, fontFamily: th.fontMono,
                          fontSize: 14, fontWeight: 700, textAlign: 'center',
                        }}
                      />
                      )}
                    </div>
                  ),
                )}
              </div>

              <div style={{ textAlign: 'right', minWidth: 74 }}>
                <div style={{
                  fontFamily: th.fontUI, fontSize: 9.5, fontWeight: 600, letterSpacing: 0,
                  color: th.textFaint,
                }}>Poids</div>
                {computed || readOnly ? (
                  <>
                    {/* Même encre et même jauge que la colonne « Poids » de la liste des paires
                        côté joueur : c'est le même nombre, il se lit pareil des deux côtés. */}
                    <div style={{ ...figure(th, 19, 600), color: th.text }}>
                      {r.seedWeight ?? '—'}
                    </div>
                    {r.seedWeight != null && maxWeight > 0 && (
                      <div aria-hidden="true" style={{
                        height: 3, marginTop: 5, marginLeft: 'auto',
                        width: `${Math.round(weightRatio(r.seedWeight) * 100)}%`,
                        background: th.text, opacity: 0.55,
                      }} />
                    )}
                  </>
                ) : (
                  <input
                    type="number" min={0} inputMode="numeric" placeholder="—"
                    aria-label={`Poids de ${r.captainName} / ${r.partnerName}`}
                    value={draft[`${r.regId}:manual`] ?? (r.seedWeight != null ? String(r.seedWeight) : '')}
                    onChange={(e) => setDraft((d) => ({ ...d, [`${r.regId}:manual`]: e.target.value }))}
                    onBlur={() => saveWeight(r.regId)}
                    style={{
                      width: 74, height: 36, borderRadius: 10, border: `1px dashed ${th.line}`,
                      background: 'transparent', color: th.text, fontFamily: th.fontMono,
                      fontSize: 16, fontWeight: 700, textAlign: 'center',
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </DrawPanel>
  );
}

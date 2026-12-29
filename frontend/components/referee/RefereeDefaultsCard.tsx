'use client';
import { useState, type ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { DetailsVisibilityPicker } from '@/components/tournament/DetailsVisibilityPicker';
import { ScoreFormatPicker } from '@/components/tournament/ScoreFormatPicker';
import { PalettePicker } from '@/components/tournament/PalettePicker';
import { TournamentTabs } from '@/components/tournament/TournamentTabs';
import type { DrawMode, RefereeDefaults } from '@/lib/api';

/** Miroir de `SEED_COUNT_CHOICES` (backend) — puissances de 2, les TS se placent par bandes. */
const SEED_CHOICES = [2, 4, 8, 16] as const;

/**
 * **Vos tournois par défaut** — ce que le J/A remet à l'identique à chaque épreuve : ce que les
 * joueurs voient, le format, le tirage, la couleur, le groupe de discussion.
 *
 * ⚠️ Ce ne sont que des POINTS DE DÉPART : recopiés sur un tournoi au moment où il y est désigné
 * (jamais par-dessus un choix déjà fait), puis réglables tournoi par tournoi. La phrase de pied
 * le DIT, sinon le J/A croit qu'une modification ici rejaillit sur ses épreuves en cours.
 * ⚠️ Le mode de tirage et les têtes de série ne sont qu'une PRÉ-SÉLECTION de l'écran Tirage.
 * ⚠️ Replié par défaut, comme « Comment vous joindre » : un réglage qu'on pose une fois ne doit
 * pas occuper le haut de la page au-dessus des tournois.
 */
export function RefereeDefaultsCard({ value, onChange }: {
  value: RefereeDefaults;
  onChange: (patch: RefereeDefaults) => void;
}) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  const chosen = Object.keys(value).length;
  const summary = chosen === 0 ? 'Aucun choix — chaque tournoi part des réglages standard' : `${chosen} réglage${chosen > 1 ? 's' : ''} choisi${chosen > 1 ? 's' : ''}`;
  const hint = { fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '0 0 8px', lineHeight: 1.5 } as const;
  const mode: DrawMode = value.drawMode ?? 'SEEDED';

  return (
    <section aria-label="Vos tournois par défaut" style={{ ...cardStyle(th), padding: open ? '14px 20px 18px' : '12px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: 0, margin: 0, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: th.fontUI }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: th.text, flexShrink: 0 }}>Vos tournois par défaut</span>
        <span style={{ fontSize: 13, color: th.textMute, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</span>
        <span style={{ marginLeft: 'auto', fontSize: 13.5, fontWeight: 600, color: th.accentInk, flexShrink: 0 }}>{open ? 'Fermer' : 'Modifier'}</span>
      </button>

      {open && (
        <div style={{ display: 'grid', gap: 22, maxWidth: 560 }}>
          <Block title="Ce que voient les joueurs">
            <DetailsVisibilityPicker pairs={value.pairsVisibility} draw={value.drawVisibility}
              showRankPoints={value.showRankPoints ?? true} announceOnly={value.groupChatAnnounceOnly ?? false}
              onChange={onChange} />
          </Block>

          <Block title="Format de match">
            <ScoreFormatPicker value={value.scoreFormat} onChange={(k) => onChange({ scoreFormat: k })} />
          </Block>

          <Block title="Le tirage">
            <p style={hint}>Pré-choisi sur l’écran Tirage — vous décidez toujours au moment de tirer.</p>
            <TournamentTabs variant="segment" ariaLabel="Mode de tirage" value={mode}
              onChange={(m) => onChange({ drawMode: m })}
              options={[
                { value: 'SEEDED' as DrawMode, label: 'Réglementaire' },
                { value: 'RANDOM' as DrawMode, label: 'Tirage au sort intégral' },
              ]} />
            {mode === 'SEEDED' && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute, marginBottom: 6 }}>Têtes de série protégées</div>
                <TournamentTabs variant="segment" ariaLabel="Têtes de série protégées"
                  value={value.seedCount == null ? 'auto' : String(value.seedCount)}
                  onChange={(v) => onChange({ seedCount: v === 'auto' ? null : Number(v) })}
                  options={[{ value: 'auto', label: 'Règle FFT' }, ...SEED_CHOICES.map((k) => ({ value: String(k), label: String(k) }))]} />
                <p style={{ ...hint, margin: '8px 0 0' }}>Ramené au plus proche possible si le tableau est plus petit.</p>
              </div>
            )}
          </Block>

          <Block title="Couleur du tournoi">
            <PalettePicker value={value.palette} onChange={(k) => onChange({ palette: k })} />
          </Block>

          <Block title="Groupe de discussion">
            <SwitchRow checked={value.groupChat ?? true} onChange={(v) => onChange({ groupChat: v })}
              title="Ouvrir le groupe à la clôture des inscriptions"
              description="Vous et tous les inscrits confirmés, pour les convocations et les infos du jour." />
          </Block>

          <p style={{ ...hint, margin: 0 }}>
            Appliqué à chaque tournoi où le club vous désigne juge-arbitre, sans jamais écraser ce qui
            y est déjà réglé. Vous pouvez toujours tout changer tournoi par tournoi, dans ses réglages.
          </p>
        </div>
      )}
    </section>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  const { th } = useTheme();
  return (
    <div>
      <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 650, color: th.text, marginBottom: 10 }}>{title}</div>
      {children}
    </div>
  );
}

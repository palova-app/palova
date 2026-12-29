'use client';
import { RefObject } from 'react';
import { ACCENTS, BACKGROUND_TINT_DEFS, DEFAULT_BACKGROUND_TINT, TITLE_FONTS, TitleFontKey, makeTheme } from '@/lib/theme/theme';
import { Btn, Segmented } from '@/components/ui/atoms';
import { AccentPicker } from './AccentPicker';
import { ClubCover } from '@/components/club/ClubCover';
import { LogoStudio } from './LogoStudio';
import type { LogoWarning } from '@/lib/club/clubLogos';
import { SettingsTabProps, useSettingsStyles } from './shared';

type LogoVariant = 'icon' | 'wide' | 'wide-dark';
interface Props extends SettingsTabProps {
  coverUploading: boolean;
  logoUploading: LogoVariant | null;
  logoWarnings: Partial<Record<LogoVariant, LogoWarning>>;
  onPickLogo: (variant: LogoVariant, file: File) => void;
  onDeleteLogo: (variant: 'wide' | 'wide-dark') => void;
  coverInputRef: RefObject<HTMLInputElement | null>;
  pickCover: (f: File | undefined) => void;
}

// « Thème Palova par défaut » = la MARQUE, pas l'ancienne valeur par défaut de la colonne.
// Le lime historique (#d6ff3f) ne convient plus : il n'obtient que 1,15:1 face à une surface
// claire, donc `auditAccent` l'aurait signalé « se confond avec le fond des cartes » juste
// après un clic sur ce bouton — le produit se serait contredit lui-même.
const DEFAULT_ACCENT = ACCENTS.blue;
const DEFAULT_TINT = DEFAULT_BACKGROUND_TINT;
const DEFAULT_THEME_MODE = 'floodlit';
// La typographie fait partie du thème : sans elle, un club en « Néon » qui remet le thème par
// défaut garderait ses titres en Bebas Neue — remise à moitié faite. La baseline, elle, n'y
// figure PAS : c'est le contenu du club, ses propres mots, au même titre que son logo.
const DEFAULT_TITLE_FONT: TitleFontKey = 'sport';

export function SettingsIdentity({ club, set, coverUploading, logoUploading, logoWarnings, onPickLogo, onDeleteLogo, coverInputRef, pickCover }: Props) {
  const { th, card, label, field, h2 } = useSettingsStyles();
  const isDefaultTheme = club.accentColor === DEFAULT_ACCENT
    && club.backgroundTint === DEFAULT_TINT && club.defaultThemeMode === DEFAULT_THEME_MODE
    && club.titleFont === DEFAULT_TITLE_FONT;
  const resetTheme = () => {
    set('accentColor', DEFAULT_ACCENT);
    set('backgroundTint', DEFAULT_TINT);
    set('defaultThemeMode', DEFAULT_THEME_MODE);
    set('titleFont', DEFAULT_TITLE_FONT);
  };
  return (
    <>
      <div style={card}>
        <h2 style={{ ...h2, marginBottom: 16 }}>Profil</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div><span style={label}>Nom du club</span><input value={club.name} onChange={(e) => set('name', e.target.value)} style={field} /></div>
          <div>
            <span style={label}>Baseline du club</span>
            <input aria-label="Baseline du club" maxLength={60} value={club.tagline ?? ''}
              onChange={(e) => set('tagline', e.target.value)} style={field}
              placeholder="Une ligne qui vous résume, ex. « Le padel toute l’année »" />
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, display: 'block', marginTop: 6 }}>
              Affichée sous le nom de votre club, sur votre page et dans l’annuaire · 60 caractères max
            </span>
          </div>
          <div><span style={label}>Description</span><textarea value={club.description ?? ''} onChange={(e) => set('description', e.target.value)} rows={2} style={{ ...field, height: 'auto', padding: '10px 14px', resize: 'vertical' }} /></div>
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 2 }}><span style={label}>Adresse</span><input value={club.address} onChange={(e) => set('address', e.target.value)} style={field} /></div>
            <div style={{ flex: 1 }}><span style={label}>Ville</span><input value={club.city ?? ''} onChange={(e) => set('city', e.target.value)} style={field} /></div>
          </div>
          <div><span style={label}>Fuseau horaire</span><input value={club.timezone} onChange={(e) => set('timezone', e.target.value)} placeholder="Europe/Paris" style={field} /></div>
        </div>
      </div>

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <h2 style={{ ...h2, marginBottom: 0 }}>Identité visuelle</h2>
          {!isDefaultTheme && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
              <Btn type="button" variant="ghost" onClick={resetTheme}>
                Revenir au thème Palova par défaut
              </Btn>
              <span style={{ fontFamily: th.fontUI, fontSize: 11, color: th.textFaint, textAlign: 'right' }}>
                Couleurs, ambiance et police — vos logos, photo et textes restent inchangés
              </span>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <span style={label}>Logos du club</span>
            <LogoStudio club={club} uploading={logoUploading} warnings={logoWarnings}
              onPick={onPickLogo} onDelete={onDeleteLogo} />
          </div>
          <div>
            <span style={label}>Image de couverture</span>
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '0 0 10px' }}>
              Illustre votre club dans l&apos;annuaire des clubs. Sans photo importée, une belle photo de court est utilisée automatiquement par défaut.
            </p>
            <div style={{ borderRadius: 14, overflow: 'hidden', border: `1px solid ${th.line}`, marginBottom: 10, opacity: coverUploading ? 0.5 : 1 }}>
              <ClubCover club={{ name: club.name, slug: club.slug, accentColor: club.accentColor, coverImageUrl: club.coverImageUrl }} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }}
                aria-label="Choisir une image de couverture"
                onChange={(e) => { pickCover(e.target.files?.[0]); e.target.value = ''; }} />
              <Btn type="button" variant="surface" disabled={coverUploading} onClick={() => coverInputRef.current?.click()}>
                {coverUploading ? 'Envoi…' : 'Importer une photo'}
              </Btn>
              {club.coverImageUrl && (
                <Btn type="button" variant="ghost" disabled={coverUploading} onClick={() => set('coverImageUrl', null)}>
                  Utiliser l&apos;illustration automatique
                </Btn>
              )}
            </div>
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, display: 'block', marginTop: 6 }}>JPEG, PNG ou WebP · 2 Mo max</span>
          </div>
          <div>
            <span style={label}>Ambiance de fond</span>
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '0 0 10px' }}>
              La teinte des fonds et des cartes. Chaque ambiance vaut pour le thème clair
              comme pour le thème sombre — vos joueurs gardent le choix entre les deux.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {BACKGROUND_TINT_DEFS.map((t) => {
                const day = makeTheme('daylight', { tint: t.key, accent: club.accentColor });
                const night = makeTheme('floodlit', { tint: t.key, accent: club.accentColor });
                const preview = club.defaultThemeMode === 'floodlit' ? night : day;
                const selected = club.backgroundTint === t.key;
                return (
                  <button key={t.key} type="button" aria-label={`Ambiance ${t.label}`} aria-pressed={selected}
                    onClick={() => set('backgroundTint', t.key)}
                    style={{
                      width: 92, padding: 8, borderRadius: 12, cursor: 'pointer', background: preview.bg,
                      border: selected ? `2px solid ${th.text}` : '2px solid transparent',
                      boxShadow: `inset 0 0 0 1px ${th.line}`,
                    }}>
                    {/* Moitié claire + moitié sombre : en mode sombre les teintes restent volontairement
                        foncées pour le contraste, donc une vignette 100% sombre les tasse visuellement —
                        la moitié claire garde la nuance lisible quel que soit le thème par défaut du club. */}
                    <span style={{
                      display: 'flex', height: 26, borderRadius: 7, overflow: 'hidden',
                      boxShadow: `inset 0 0 0 1px ${preview.textFaint}55`,
                    }}>
                      <span style={{ flex: 1, background: day.surface }} />
                      <span style={{ flex: 1, background: night.surface }} />
                    </span>
                    <span style={{ display: 'block', height: 6, width: 30, borderRadius: 3, background: preview.accent, margin: '7px auto 0' }} />
                    <span style={{ display: 'block', marginTop: 7, fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: preview.text }}>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <span style={label}>Couleur d&apos;accent</span>
            <AccentPicker value={club.accentColor} onChange={(hex) => set('accentColor', hex)} />
          </div>
          <div>
            <span style={label}>Police des titres</span>
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '0 0 10px' }}>
              Utilisée pour les titres de votre Club-house. Les grilles de réservation et les
              prix gardent la police standard, pour rester lisibles.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {(Object.keys(TITLE_FONTS) as TitleFontKey[]).map((key) => {
                const selected = club.titleFont === key;
                return (
                  <button key={key} type="button" aria-label={`Police ${TITLE_FONTS[key].label}`} aria-pressed={selected}
                    onClick={() => set('titleFont', key)}
                    style={{
                      padding: '10px 16px', borderRadius: 12, cursor: 'pointer', background: th.surface2,
                      border: selected ? `2px solid ${th.text}` : '2px solid transparent',
                      boxShadow: `inset 0 0 0 1px ${th.line}`, color: th.text, textAlign: 'left',
                    }}>
                    <span style={{ display: 'block', fontFamily: TITLE_FONTS[key].title, fontSize: 21, fontWeight: 600, letterSpacing: -0.3 }}>
                      {club.name || 'Votre club'}
                    </span>
                    <span style={{ display: 'block', marginTop: 4, fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
                      {TITLE_FONTS[key].label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <span style={label}>Thème par défaut</span>
            <Segmented
              options={[{ value: 'daylight', label: 'Clair' }, { value: 'floodlit', label: 'Sombre' }]}
              value={club.defaultThemeMode}
              onChange={(v) => set('defaultThemeMode', v)}
            />
          </div>
        </div>
      </div>
    </>
  );
}

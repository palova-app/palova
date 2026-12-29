'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { FacetChip, FILTER_TINTS } from '@/components/ui/FacetChip';
import { FacetMenuChip } from '@/components/ui/FacetMenuChip';
import { LevelRangeSlider } from '@/components/player/LevelRangeSlider';
import { QuandPanel } from '@/components/match/QuandPanel';
import { fmtLevel } from '@/lib/level/levelMatch';
import type { AlertHourBounds } from '@/lib/match/matchAlerts';
import type { OffPeakHours } from '@/lib/api';
import {
  dayFilterActive, hourFilterActive, whenChipLabel,
  type DayPreset, type TimeOfDay, type WhenFilterState,
} from '@/lib/match/partiesWhen';

export type KindFilter = 'all' | 'competitive' | 'friendly';
export type GenderFilter = 'all' | 'WOMEN' | 'MIXED';
export type AvailabilityFilter = 'all' | 'free';

/** Une option de la facette Sport : un sport du club qui ouvre des parties (padel, tennis). */
export interface SportFilterOption { key: string; name: string }

const LEVEL_MIN = 1;
const LEVEL_MAX = 8;

// Nombre de facettes ACTIVES. ⚠️ Ne nourrit plus un badge (le bouton « Filtres » a disparu de
// /parties le 2026-09-01, la rangée de puces EST l'état) mais la CONDITION d'affichage
// d'« Effacer » : c'est lui qui sait qu'un filtre invisible (sport orphelin, niveau d'un club
// qui a coupé le classement) ne doit pas compter — sinon « Effacer » s'afficherait sans qu'on
// voie ce qu'il efface.
export function matchesFilterCount(f: {
  levelEnabled: boolean; authenticated: boolean; fMin: number; fMax: number;
  kindFilter: KindFilter; genderFilter: GenderFilter; availability: AvailabilityFilter;
  sportOptionCount: number; sportFilter: string;
  when: WhenFilterState;
}): number {
  const levelActive = f.levelEnabled && f.authenticated && (f.fMin > LEVEL_MIN || f.fMax < LEVEL_MAX);
  const sportActive = f.sportOptionCount > 1 && f.sportFilter !== 'all';
  return (levelActive ? 1 : 0)
    + (f.levelEnabled && f.kindFilter !== 'all' ? 1 : 0)
    + (f.genderFilter !== 'all' ? 1 : 0)
    + (f.availability !== 'all' ? 1 : 0)
    + (sportActive ? 1 : 0)
    + (dayFilterActive(f.when) ? 1 : 0)
    + (hourFilterActive(f.when) ? 1 : 0);
}

export interface MatchesFilterBarProps {
  levelEnabled: boolean;
  authenticated: boolean;
  myLevel: number | null;
  myLevelMin: number | null;
  myLevelMax: number | null;
  fMin: number;
  fMax: number;
  onLevelChange: (min: number, max: number) => void;
  kindFilter: KindFilter;
  onKindChange: (k: KindFilter) => void;
  genderFilter: GenderFilter;
  onGenderChange: (g: GenderFilter) => void;
  availability: AvailabilityFilter;
  onAvailabilityChange: (a: AvailabilityFilter) => void;
  /** Sports du club qui ouvrent des parties. La puce n'est rendue qu'à partir de DEUX. */
  sportOptions: SportFilterOption[];
  sportFilter: string;
  onSportChange: (key: string) => void;
  bounds: AlertHourBounds;
  offPeakHours: OffPeakHours | null;
  when: WhenFilterState;
  onDayPresetChange: (p: DayPreset | null) => void;
  onDayRangeChange: (from: string | null, to: string | null) => void;
  onTimeOfDayChange: (t: TimeOfDay) => void;
  onHourRangeChange: (from: string | null, to: string | null) => void;
  onClearAll: () => void;
  resultCount: number;
}

type FacetKey = 'quand' | 'niveau' | 'type' | 'genre' | 'places' | 'sport';

/**
 * Rangée de filtres de /parties : SIX puces qui portent leur valeur et ouvrent un panneau en
 * place (2026-09-01). Remplace six groupes dépliés de 21 pastilles, dont un tiers ne servait
 * qu'à dire « aucun filtre » — sur mobile le dispositif poussait la première partie sous le pli.
 *
 * ⚠️ Le bouton « ⚙ Filtres · N » a disparu de cette page : la rangée EST l'état, toujours
 * visible. `FiltersToggle` reste employé pour « Alertes » (et par /events, tournois, clubs).
 * ⚠️ Une seule puce ouverte à la fois (`openFacet`).
 * ⚠️ `FacetChip`/`FacetGroup` restent intacts : trois surfaces sœurs les consomment encore.
 * docs/superpowers/specs/2026-09-01-filtres-puces-menus-parties-design.md
 */
export function MatchesFilterBar({
  levelEnabled, authenticated, myLevel, myLevelMin, myLevelMax, fMin, fMax, onLevelChange,
  kindFilter, onKindChange, genderFilter, onGenderChange, availability, onAvailabilityChange,
  sportOptions, sportFilter, onSportChange,
  bounds, offPeakHours, when,
  onDayPresetChange, onDayRangeChange, onTimeOfDayChange, onHourRangeChange,
  onClearAll, resultCount,
}: MatchesFilterBarProps) {
  const { th } = useTheme();
  const [openFacet, setOpenFacet] = useState<FacetKey | null>(null);
  const toggle = (k: FacetKey) => setOpenFacet((cur) => (cur === k ? null : k));

  const showLevel = levelEnabled && authenticated;
  const showSport = sportOptions.length > 1;

  const activeCount = matchesFilterCount({
    levelEnabled, authenticated, fMin, fMax, kindFilter, genderFilter, availability,
    sportOptionCount: sportOptions.length, sportFilter, when,
  });

  // ⚠️ Le libellé de la puce Niveau est GELÉ tant que son panneau est ouvert : porter la
  // fourchette la ferait changer de largeur à chaque dixième pendant le glissement, et la
  // rangée sauterait sous le doigt (bug du 2026-08-04). Les choix DISCRETS, eux, mettent leur
  // puce à jour immédiatement — c'est le seul accusé de réception du tap.
  const levelSet = fMin > LEVEL_MIN || fMax < LEVEL_MAX;
  const levelValue = levelSet && openFacet !== 'niveau' ? `${fmtLevel(fMin)}–${fmtLevel(fMax)}` : null;

  const kindValue = kindFilter === 'competitive' ? 'Classée' : kindFilter === 'friendly' ? 'Amicale' : null;
  const genderValue = genderFilter === 'WOMEN' ? 'Féminine' : genderFilter === 'MIXED' ? 'Mixte' : null;
  const placesValue = availability === 'free' ? 'Places libres' : null;
  const sportValue = showSport ? (sportOptions.find((s) => s.key === sportFilter)?.name ?? null) : null;

  const rowChips = { display: 'flex', flexWrap: 'wrap' as const, gap: 7, alignItems: 'center' };

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ borderRadius: 16, background: th.bgElev, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
        <div id="matches-filters-facets" style={{ ...rowChips, padding: '12px 14px' }}>
          <FacetMenuChip label="Quand" value={whenChipLabel(when)} tint={FILTER_TINTS.quand}
            open={openFacet === 'quand'} onToggle={() => toggle('quand')}
            onClear={() => { onDayPresetChange(null); onTimeOfDayChange('all'); }}>
            <QuandPanel when={when} bounds={bounds} offPeakHours={offPeakHours}
              onDayPresetChange={onDayPresetChange} onDayRangeChange={onDayRangeChange}
              onTimeOfDayChange={onTimeOfDayChange} onHourRangeChange={onHourRangeChange} />
          </FacetMenuChip>

          {showLevel && (
            <FacetMenuChip label="Niveau" value={levelValue} tint={FILTER_TINTS.niveau}
              open={openFacet === 'niveau'} onToggle={() => toggle('niveau')}
              onClear={() => onLevelChange(LEVEL_MIN, LEVEL_MAX)}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={rowChips}>
                  {myLevel != null && myLevelMin != null && myLevelMax != null && (
                    <FacetChip label={`À mon niveau · ${fmtLevel(myLevelMin)}–${fmtLevel(myLevelMax)}`}
                      tint={FILTER_TINTS.niveau} active={fMin === myLevelMin && fMax === myLevelMax}
                      onClick={() => onLevelChange(myLevelMin, myLevelMax)} />
                  )}
                  <FacetChip label="Tous" tint={FILTER_TINTS.niveau} active={!levelSet}
                    onClick={() => onLevelChange(LEVEL_MIN, LEVEL_MAX)} />
                </div>
                <div style={{ maxWidth: 430 }}>
                  <LevelRangeSlider compact min={fMin} max={fMax} onChange={onLevelChange} />
                </div>
              </div>
            </FacetMenuChip>
          )}

          {levelEnabled && (
            <FacetMenuChip label="Type" value={kindValue} tint={FILTER_TINTS.typePartie}
              open={openFacet === 'type'} onToggle={() => toggle('type')}
              onClear={() => onKindChange('all')}>
              <div style={rowChips}>
                <FacetChip label="Toutes" tint={FILTER_TINTS.typePartie} active={kindFilter === 'all'} onClick={() => onKindChange('all')} />
                <FacetChip label="Classée" tint={FILTER_TINTS.typePartie} active={kindFilter === 'competitive'} onClick={() => onKindChange('competitive')} />
                <FacetChip label="Amicale" tint={FILTER_TINTS.typePartie} active={kindFilter === 'friendly'} onClick={() => onKindChange('friendly')} />
              </div>
            </FacetMenuChip>
          )}

          <FacetMenuChip label="Genre" value={genderValue} tint={FILTER_TINTS.genre}
            open={openFacet === 'genre'} onToggle={() => toggle('genre')}
            onClear={() => onGenderChange('all')}>
            <div style={rowChips}>
              <FacetChip label="Tous" tint={FILTER_TINTS.genre} active={genderFilter === 'all'} onClick={() => onGenderChange('all')} />
              <FacetChip label="Féminine" tint={FILTER_TINTS.genre} active={genderFilter === 'WOMEN'} onClick={() => onGenderChange('WOMEN')} />
              <FacetChip label="Mixte" tint={FILTER_TINTS.genre} active={genderFilter === 'MIXED'} onClick={() => onGenderChange('MIXED')} />
            </div>
          </FacetMenuChip>

          <FacetMenuChip label="Places" value={placesValue} tint={FILTER_TINTS.disponibilite}
            open={openFacet === 'places'} onToggle={() => toggle('places')}
            onClear={() => onAvailabilityChange('all')}>
            <div style={rowChips}>
              <FacetChip label="Toutes" tint={FILTER_TINTS.disponibilite} active={availability === 'all'} onClick={() => onAvailabilityChange('all')} />
              <FacetChip label="Places libres" tint={FILTER_TINTS.disponibilite} active={availability === 'free'} onClick={() => onAvailabilityChange('free')} />
            </div>
          </FacetMenuChip>

          {showSport && (
            <FacetMenuChip label="Sport" value={sportValue} tint={FILTER_TINTS.sport}
              open={openFacet === 'sport'} onToggle={() => toggle('sport')}
              onClear={() => onSportChange('all')}>
              <div style={rowChips}>
                <FacetChip label="Tous les sports" tint={FILTER_TINTS.sport} active={sportFilter === 'all'} onClick={() => onSportChange('all')} />
                {sportOptions.map((s) => (
                  <FacetChip key={s.key} label={s.name} tint={FILTER_TINTS.sport}
                    active={sportFilter === s.key} onClick={() => onSportChange(s.key)} />
                ))}
              </div>
            </FacetMenuChip>
          )}
        </div>

        <div data-testid="matches-filter-footer" style={{
          padding: '9px 14px', borderTop: `1px solid ${th.line}`,
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.text }}>
            {resultCount} partie{resultCount > 1 ? 's' : ''}
          </span>
          {activeCount > 0 && (
            <button type="button" onClick={onClearAll} style={{
              marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer',
              fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, padding: '4px 6px',
            }}>Effacer</button>
          )}
        </div>
      </div>
    </div>
  );
}

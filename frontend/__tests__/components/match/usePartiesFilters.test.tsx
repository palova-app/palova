import { renderHook, act } from '@testing-library/react';
import { usePartiesFilters } from '@/components/match/usePartiesFilters';

describe('usePartiesFilters', () => {
  beforeEach(() => localStorage.clear());

  it('part des défauts et n’écrit rien tant qu’on ne règle rien', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'clubhouse', openByDefault: false }));
    expect(result.current.state.fMin).toBe(1);
    expect(result.current.state.fMax).toBe(8);
    expect(result.current.open).toBe(false);
    expect(localStorage.getItem('palova:clubhouse-parties-filters')).toBeNull();
  });

  it('un geste écrit la préférence complète de SA portée', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'clubhouse', openByDefault: false }));
    act(() => result.current.bar.onGenderChange('MIXED'));
    expect(result.current.state.genderFilter).toBe('MIXED');
    expect(JSON.parse(localStorage.getItem('palova:clubhouse-parties-filters')!).genderFilter).toBe('MIXED');
    expect(localStorage.getItem('palova:parties-filters')).toBeNull();
  });

  it('restaure la préférence mémorisée au montage — sauf le JOUR, jamais mémorisé', () => {
    localStorage.setItem('palova:clubhouse-parties-filters', JSON.stringify({
      fMin: 3, fMax: 5, kindFilter: 'friendly', genderFilter: 'all', availability: 'free',
      sport: 'padel', timeOfDay: 'evening', hourFrom: null, hourTo: null,
    }));
    const { result } = renderHook(() => usePartiesFilters({ scope: 'clubhouse', openByDefault: false }));
    expect(result.current.state.fMin).toBe(3);
    expect(result.current.state.availability).toBe('free');
    expect(result.current.state.when.timeOfDay).toBe('evening');
    expect(result.current.state.when.dayPreset).toBeNull();
  });

  it('poser une plage d’heures éteint la tranche, et réciproquement', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'club', openByDefault: true }));
    act(() => result.current.bar.onHourRangeChange('09:00', '12:00'));
    expect(result.current.state.when.timeOfDay).toBe('all');
    act(() => result.current.bar.onTimeOfDayChange('evening'));
    expect(result.current.state.when.hourFrom).toBeNull();
  });

  it('le jour n’est jamais persisté', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'clubhouse', openByDefault: false }));
    act(() => result.current.bar.onDayPresetChange('today'));
    expect(result.current.state.when.dayPreset).toBe('today');
    expect(localStorage.getItem('palova:clubhouse-parties-filters')).toBeNull();
  });

  it('autoLevel centre la fourchette sur mon niveau — jamais si j’ai déjà réglé', () => {
    const { result, rerender } = renderHook(
      ({ lvl }) => usePartiesFilters({ scope: 'club', openByDefault: true, autoLevel: true, myLevel: lvl }),
      { initialProps: { lvl: null as number | null } },
    );
    rerender({ lvl: 5.2 });
    expect([result.current.state.fMin, result.current.state.fMax]).toEqual([4, 6]);
    act(() => result.current.bar.onLevelChange(1, 8));
    rerender({ lvl: 6.4 });
    expect([result.current.state.fMin, result.current.state.fMax]).toEqual([1, 8]);
  });

  it('sans autoLevel, le niveau du joueur ne déplace rien', () => {
    const { result, rerender } = renderHook(
      ({ lvl }) => usePartiesFilters({ scope: 'clubhouse', openByDefault: false, myLevel: lvl }),
      { initialProps: { lvl: null as number | null } },
    );
    rerender({ lvl: 5.2 });
    expect([result.current.state.fMin, result.current.state.fMax]).toEqual([1, 8]);
  });

  it('le tiroir se mémorise', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'discover', openByDefault: false }));
    act(() => result.current.toggleOpen());
    expect(result.current.open).toBe(true);
    expect(localStorage.getItem('palova:discover-parties-filters-open')).toBe('1');
  });

  it('Effacer remet tout à zéro, jour compris', () => {
    const { result } = renderHook(() => usePartiesFilters({ scope: 'club', openByDefault: true }));
    act(() => result.current.bar.onGenderChange('WOMEN'));
    act(() => result.current.bar.onDayPresetChange('today'));
    act(() => result.current.bar.onClearAll());
    expect(result.current.state.genderFilter).toBe('all');
    expect(result.current.state.when.dayPreset).toBeNull();
  });
});

'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useState, useEffect, useCallback, CSSProperties } from 'react';
import { api, AdminResource, AdminClubSport, Sponsor } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { COURT_FORMATS, COVERAGE_OPTIONS, Coverage } from '@/lib/booking/courtType';
import { Btn } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { validateResourceFields, ResourceFieldErrors, ResourceFieldKey } from '@/lib/booking/resourceValidation';
import { CourtProfileStudio } from '@/components/admin/courts/CourtProfileStudio';
import { CourtHoursDialog } from '@/components/admin/courts/CourtHoursDialog';
import { weeklySummary, resolveWeeklyHours, type WeeklyHours } from '@/lib/booking/openingHours';
import { humanError } from '@/lib/errors';
import { sportHasTeams } from '@/lib/level/level';
import { nounForms, resourceWord } from '@/lib/booking/resourceNoun';

const STEP_OPTIONS = [15, 30, 45, 60, 90, 120];

export default function AdminResourcesPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const admin = isClubAdmin(useAdminRole());
  const [resources, setResources] = useState<AdminResource[]>([]);
  const [sports, setSports]       = useState<AdminClubSport[]>([]);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);

  const [nr, setNr] = useState({ name: '', clubSportId: '', surface: '', coverage: 'indoor', lighting: true, format: 'double', price: '25', offPeakPrice: '', openHour: '8', closeHour: '22', slotStepMin: '' });
  const [creating, setCreating] = useState(false);
  const [createErrors, setCreateErrors] = useState<ResourceFieldErrors>({});
  const [rowErrors, setRowErrors] = useState<Record<string, ResourceFieldErrors>>({});
  const [dragId, setDragId]     = useState<string | null>(null);
  const [dirty, setDirty]       = useState<Set<string>>(new Set());
  const [saving, setSaving]     = useState(false);
  const [toDelete, setToDelete] = useState<AdminResource | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [profileFor, setProfileFor] = useState<AdminResource | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  // Horaires du club, relus ici : `useClub()` sert le DTO PUBLIC, qui ne les porte pas.
  const [clubHours, setClubHours] = useState<WeeklyHours | null>(null);
  const [hoursFor, setHoursFor] = useState<string | null>(null);

  // ⚠️ La bordure vit sur la CELLULE, pas sur la rangée : la table est en `border-collapse:
  // separate` (obligatoire pour que la colonne du nom puisse être collée — Chrome ignore
  // `position: sticky` sur une cellule quand les bordures sont fusionnées), et en mode séparé
  // une bordure posée sur `<tr>` n'est tout simplement pas rendue.
  const cell: CSSProperties = { padding: '10px 8px', fontFamily: th.fontUI, fontSize: 14, color: th.text, borderBottom: `1px solid ${th.line}` };
  /**
   * Colonnes tenues à gauche pendant le défilement horizontal du tableau (12 colonnes, qui
   * déborde sous ~1000px).
   *
   * ⚠️ Sans elles, on faisait défiler jusqu'aux prix ou aux horaires sans plus savoir QUEL
   * terrain on réglait — le tableau était inutilisable sur téléphone (balayage du 2026-08-10).
   * ⚠️ Le fond doit être OPAQUE (`th.surface`) : les colonnes suivantes défilent dessous.
   * ⚠️ Exige `border-collapse: separate` sur la table — Chrome ignore `position: sticky` sur
   *    une cellule quand les bordures sont fusionnées. D'où la bordure portée par `cell`.
   */
  const stickyCol = (left: number): CSSProperties => ({
    position: 'sticky', left, zIndex: 1, background: th.surface,
    // Ombre portée uniquement vers la droite : marque la couture et dit que ça défile.
    boxShadow: `6px 0 7px -7px rgba(0,0,0,.22)`,
  });
  const input: CSSProperties = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '6px 8px', fontFamily: th.fontUI, fontSize: 14 };
  const label: CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 5 };
  const errText: CSSProperties = { color: ACCENTS.coral, fontSize: 11.5, fontWeight: 600, fontFamily: th.fontUI, marginTop: 2, maxWidth: 170, lineHeight: 1.25 };
  const errBorder = (on?: string): CSSProperties => (on ? { borderColor: ACCENTS.coral } : {});

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    try {
      setError(null);
      const [res, sp, spon, detail] = await Promise.all([
        api.adminGetResources(clubId, token), api.adminGetSports(clubId, token), api.adminGetSponsors(clubId, token),
        api.adminGetClub(clubId, token),
      ]);
      setResources(res);
      setSports(sp);
      setSponsors(spon);
      setClubHours(detail.weeklyHours);
      setNr((n) => (n.clubSportId || sp.length === 0 ? n : { ...n, clubSportId: sp[0].id, surface: sp[0].sport.surfaces?.[0] ?? '' }));
    } catch (e) {
      setError(humanError(e));
    } finally {
      setLoading(false);
    }
  }, [token, clubId]);

  useEffect(() => { if (ready && token && clubId && admin) load(); }, [ready, token, clubId, admin, load]);

  const markDirty = (id: string) => setDirty((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));

  const clearRowErr = (id: string, k: ResourceFieldKey) =>
    setRowErrors((m) => {
      const e = m[id];
      if (!e || !e[k]) return m;
      const ne = { ...e }; delete ne[k];
      return { ...m, [id]: ne };
    });

  const editField = (id: string, field: 'name' | 'price' | 'offPeakPrice' | 'openHour' | 'closeHour', value: string) => {
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
    markDirty(id);
    clearRowErr(id, field);
  };

  // Édite un sous-champ d'attributes (surface/format) en préservant les autres clés (dont sortOrder).
  const editAttr = (id: string, key: 'surface' | 'format', value: string) => {
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, attributes: { ...r.attributes, [key]: value } } : r)));
    markDirty(id);
  };

  const editCoverage = (id: string, coverage: string) => {
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, attributes: { ...r.attributes, coverage: coverage as Coverage } } : r)));
    markDirty(id);
  };
  const editLighting = (id: string, lighting: boolean) => {
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, attributes: { ...r.attributes, lighting } } : r)));
    markDirty(id);
  };

  const surfacesFor = (clubSportId: string) => sports.find((s) => s.id === clubSportId)?.sport.surfaces ?? [];
  const lightingFor = (clubSportId: string) => sports.find((s) => s.id === clubSportId)?.sport.hasLighting ?? false;

  const editStep = (id: string, value: string) => {
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, slotStepMin: value === '' ? null : Number(value) } : r)));
    markDirty(id);
    clearRowErr(id, 'slotStepMin');
  };

  /**
   * Libellé du réglage hérité, pour la ligne d'un terrain.
   *
   * ⚠️ Sans pas réglé, le défaut n'est PAS `sport.defaultSlotStepMin` (30 partout au
   * catalogue) mais la DURÉE : les créneaux s'enchaînent. Annoncer « Défaut (30 min) »
   * décrivait une grille que le serveur n'a jamais servie.
   */
  const inheritedStep = (r: AdminResource) =>
    r.clubSport.slotStepMin ? `Sport : toutes les ${r.clubSport.slotStepMin} min` : 'À la suite';

  // Enregistre en une seule fois toutes les lignes modifiées.
  const saveAll = async () => {
    if (!token || !clubId || dirty.size === 0) return;
    const toSave = resources.filter((r) => dirty.has(r.id));
    const errsByRow: Record<string, ResourceFieldErrors> = {};
    for (const r of toSave) {
      const e = validateResourceFields({
        name: r.name, price: r.price, offPeakPrice: r.offPeakPrice,
        openHour: r.openHour, closeHour: r.closeHour, slotStepMin: r.slotStepMin,
      });
      if (Object.keys(e).length) errsByRow[r.id] = e;
    }
    if (Object.keys(errsByRow).length) {
      setRowErrors(errsByRow);
      setError('Corrigez les champs en rouge avant d\'enregistrer.');
      return;
    }
    setRowErrors({});
    setSaving(true);
    setError(null);
    const results = await Promise.allSettled(toSave.map((r) =>
      api.adminUpdateResource(clubId, r.id, {
        name: r.name.trim(),
        attributes: r.attributes,
        price: Number(r.price),
        offPeakPrice: r.offPeakPrice === null || r.offPeakPrice === '' ? null : Number(r.offPeakPrice),
        openHour: Number(r.openHour), closeHour: Number(r.closeHour), slotStepMin: r.slotStepMin,
      }, token),
    ));
    const failed = results.map((res, i) => ({ res, r: toSave[i] })).filter((x) => x.res.status === 'rejected');
    await load();
    setDirty(new Set());
    if (failed.length) {
      const reason = (failed[0].res as PromiseRejectedResult).reason as Error;
      setError(`Échec pour : ${failed.map((f) => f.r.name).join(', ')} (${reason.message})`);
    }
    setSaving(false);
  };

  const onDropRow = (targetId: string) => {
    if (!dragId || dragId === targetId) { setDragId(null); return; }
    const arr = [...resources];
    const from = arr.findIndex((r) => r.id === dragId);
    const to = arr.findIndex((r) => r.id === targetId);
    setDragId(null);
    if (from < 0 || to < 0) return;
    const [moved] = arr.splice(from, 1);
    arr.splice(to, 0, moved);
    setResources(arr); // optimiste
    if (token && clubId) api.adminReorderResources(clubId, arr.map((r) => r.id), token).catch((e) => setError(humanError(e)));
  };

  const toggleActive = async (r: AdminResource) => {
    if (!token || !clubId) return;
    // Optimiste, sans recharger toute la table : préserve les autres lignes en cours d'édition.
    setResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, isActive: !x.isActive } : x)));
    try { setError(null); await api.adminSetResourceActive(clubId, r.id, !r.isActive, token); }
    catch (e) {
      setResources((prev) => prev.map((x) => (x.id === r.id ? { ...x, isActive: r.isActive } : x)));
      setError(humanError(e));
    }
  };

  // Suppression définitive (refusée par le backend si la ressource a des réservations/séries).
  const confirmDelete = async () => {
    if (!token || !clubId || !toDelete) return;
    const target = toDelete;
    setDeleting(true);
    setError(null);
    try {
      await api.adminDeleteResource(clubId, target.id, token);
      setResources((prev) => prev.filter((r) => r.id !== target.id));
      setDirty((prev) => { if (!prev.has(target.id)) return prev; const n = new Set(prev); n.delete(target.id); return n; });
      setToDelete(null);
    } catch (e) {
      const msg = (e as Error).message === 'RESOURCE_HAS_RESERVATIONS'
        ? 'Cette ressource a des réservations — désactivez-la (Statut → Inactif) plutôt que de la supprimer.'
        : (e as Error).message;
      setError(msg);
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const submitProfile = async (result: { description: string | null; sponsorId: string | null }) => {
    if (!token || !clubId || !profileFor) return;
    setProfileBusy(true);
    setProfileError(null);
    try {
      const updated = await api.adminUpdateResource(clubId, profileFor.id, result, token);
      setResources((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
      setProfileFor(null);
    } catch (e) {
      setProfileError((e as Error).message);
    } finally {
      setProfileBusy(false);
    }
  };

  const uploadProfilePhoto = async (file: File) => {
    if (!token || !clubId || !profileFor) return;
    try {
      const updated = await api.adminUploadResourcePhoto(clubId, profileFor.id, file, token);
      setResources((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
    } catch (e) {
      setProfileError((e as Error).message);
    }
  };

  const clearCreateErr = (k: ResourceFieldKey) =>
    setCreateErrors((e) => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; });

  // Colonnes masquées quand elles n'apportent rien : « Surface » si aucun sport n'a de
  // matériaux (ex. club 100 % padel), « Sport » si le club n'a qu'un seul sport.
  const showSurface = sports.some((cs) => (cs.sport.surfaces?.length ?? 0) > 0);
  const showSport = sports.length > 1;
  // Couverture, éclairage et format ne veulent rien dire pour un simulateur de golf : la
  // colonne disparaît quand AUCUNE ressource du club n'en a l'usage, sinon la ligne dit « — ».
  const showCoverage = resources.some((r) => sportHasTeams(r.clubSport.sport.key));
  const showLighting = resources.some((r) => r.clubSport.sport.hasLighting);
  const showFormat = showCoverage;

  const create = async () => {
    if (!token || !clubId || !nr.clubSportId) return;
    const errs = validateResourceFields(nr);
    if (Object.keys(errs).length > 0) { setCreateErrors(errs); return; }
    setCreateErrors({});
    setCreating(true);
    try {
      setError(null);
      await api.adminCreateResource(clubId, {
        clubSportId: nr.clubSportId, name: nr.name, attributes: { surface: nr.surface || undefined, ...(sportHasTeams(sports.find((s) => s.id === nr.clubSportId)?.sport.key) ? { coverage: nr.coverage, format: nr.format } : {}), ...(lightingFor(nr.clubSportId) ? { lighting: nr.lighting } : {}) },
        price: Number(nr.price),
        offPeakPrice: nr.offPeakPrice ? Number(nr.offPeakPrice) : null,
        openHour: Number(nr.openHour), closeHour: Number(nr.closeHour),
        slotStepMin: nr.slotStepMin ? Number(nr.slotStepMin) : undefined,
      }, token);
      setNr((n) => ({ ...n, name: '', surface: surfacesFor(n.clubSportId)[0] ?? '', coverage: 'indoor', lighting: true, price: '25', offPeakPrice: '', openHour: '8', closeHour: '22', slotStepMin: '' }));
      await load();
    } catch (e) {
      setError(`Création : ${(e as Error).message}`);
    } finally { setCreating(false); }
  };

  if (!admin) {
    return <div style={{ padding: '32px 0', fontFamily: th.fontUI, color: th.textMute }}>Cette page est réservée aux administrateurs du club.</div>;
  }

  return (
    <div>
      <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: '0 0 24px', color: th.text }}>Ressources</h1></AdminPageHeader>

      {error && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}

      {loading ? (
        <div style={{ padding: '32px 0', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
      ) : (
        <>
        {/* ⚠️ Collant : la page fait près de 2 000 px avec 21 terrains. Modifier la dernière
            ligne laissait « Enregistrer » hors écran, sans rien pour dire qu'il existait. */}
        <div style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14, padding: '8px 0', background: th.bg }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: dirty.size > 0 ? th.text : th.textFaint }}>
            {dirty.size > 0 ? `${dirty.size} ligne${dirty.size > 1 ? 's' : ''} modifiée${dirty.size > 1 ? 's' : ''} non enregistrée${dirty.size > 1 ? 's' : ''}` : 'Aucune modification en attente'}
          </span>
          <Btn onClick={saveAll} disabled={saving || dirty.size === 0} icon="check">{saving ? 'Enregistrement…' : 'Enregistrer les modifications'}</Btn>
        </div>
        {/* ⚠️ 12 colonnes : ce tableau DÉBORDE sous ~1000px. Le débordement doit rester
            praticable — cf. `stickyCol` (poignée + nom tenus à gauche pendant le défilement). */}
        <div style={{ marginBottom: 28, overflowX: 'auto', borderRadius: 18, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
            <thead>
              <tr style={{ textAlign: 'left' }}>
                {['', 'Ressource', ...(showSport ? ['Sport'] : []), ...(showSurface ? ['Surface'] : []), ...(showCoverage ? ['Couverture'] : []), ...(showLighting ? ['Éclairage'] : []), ...(showFormat ? ['Format'] : []), '€ plein', '€ creux', 'Horaires', 'Départs', 'Statut'].map((h, i) => (
                  <th key={i}
                    title={h === 'Départs'
                      ? 'Tous les combien une partie peut commencer. « À la suite » = les créneaux s’enchaînent (8h, 9h30, 11h… pour 1h30). Un intervalle plus court laisse démarrer plus souvent, mais les créneaux se chevauchent : en réserver un en condamne d’autres.'
                      : undefined}
                    style={{ padding: '10px 8px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3, color: th.textMute, whiteSpace: 'nowrap', borderBottom: `1px solid ${th.line}`, textAlign: (h === 'Couverture' || h === 'Éclairage') ? 'center' : 'left',
                      // Les deux premières colonnes suivent le défilement, comme leurs cellules.
                      ...(i === 0 ? { ...stickyCol(0), boxShadow: 'none' } : i === 1 ? stickyCol(30) : {}) }}>{h}</th>
                ))}
                <th aria-hidden style={{ padding: '10px 8px', width: 30 }} />
              </tr>
            </thead>
            <tbody>
              {resources.map((r) => (
                <tr key={r.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => onDropRow(r.id)}
                  style={{ opacity: dragId === r.id ? 0.4 : (r.isActive ? 1 : 0.5), background: dragId === r.id ? th.surface2 : 'transparent' }}>
                  <td style={{ ...cell, ...stickyCol(0), boxShadow: 'none', width: 30, paddingRight: 0, cursor: 'grab' }}
                    draggable
                    onDragStart={() => setDragId(r.id)}
                    onDragEnd={() => setDragId(null)}
                    title="Glisser pour réordonner">
                    <Icon name="grip" size={18} color={th.textFaint} />
                  </td>
                  <td style={{ ...cell, ...stickyCol(30) }}>
                    <input value={r.name} onChange={(e) => editField(r.id, 'name', e.target.value)} placeholder="Nom" style={{ ...input, width: 160, fontWeight: 600, ...errBorder(rowErrors[r.id]?.name) }} />
                    {rowErrors[r.id]?.name && <div style={errText}>{rowErrors[r.id]!.name}</div>}
                  </td>
                  {showSport && <td style={{ ...cell, color: th.textMute }}>{r.clubSport.sport.name}</td>}
                  {showSurface && (
                    <td style={cell}>
                      {(r.clubSport.sport.surfaces ?? []).length > 0 ? (
                        <select value={typeof r.attributes?.surface === 'string' ? r.attributes.surface : ''} onChange={(e) => editAttr(r.id, 'surface', e.target.value)} style={{ ...input, width: 120 }}>
                          <option value="">—</option>
                          {(r.clubSport.sport.surfaces ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      ) : (
                        <span style={{ color: th.textFaint }}>—</span>
                      )}
                    </td>
                  )}
                  {showCoverage && (
                  <td style={{ ...cell, textAlign: 'center' }}>
                    {sportHasTeams(r.clubSport.sport.key) ? (
                      <select aria-label="Couverture" value={typeof r.attributes?.coverage === 'string' ? r.attributes.coverage : 'outdoor'} onChange={(e) => editCoverage(r.id, e.target.value)} style={{ ...input, width: 104 }}>
                        {COVERAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <span style={{ color: th.textFaint }}>—</span>
                    )}
                  </td>
                  )}
                  {showLighting && (
                  <td style={{ ...cell, textAlign: 'center' }}>
                    {r.clubSport.sport.hasLighting ? (
                      <input type="checkbox" aria-label="Éclairage" checked={r.attributes?.lighting === true} onChange={(e) => editLighting(r.id, e.target.checked)} />
                    ) : (
                      <span style={{ color: th.textFaint }}>—</span>
                    )}
                  </td>
                  )}
                  {showFormat && (
                  <td style={cell}>
                    {/* « Double / Simple » ne veut rien dire hors d'un sport camp contre camp (simulateur de golf). */}
                    {sportHasTeams(r.clubSport.sport.key) ? (
                      <select aria-label="Format" value={typeof r.attributes?.format === 'string' ? r.attributes.format : 'double'} onChange={(e) => editAttr(r.id, 'format', e.target.value)} style={{ ...input, width: 92 }}>
                        {COURT_FORMATS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    ) : (
                      <span style={{ color: th.textFaint }}>—</span>
                    )}
                  </td>
                  )}
                  <td style={cell}>
                    <input type="number" min={1} step="0.5" value={r.price} onChange={(e) => editField(r.id, 'price', e.target.value)} style={{ ...input, width: 76, ...errBorder(rowErrors[r.id]?.price) }} />
                    {rowErrors[r.id]?.price && <div style={errText}>{rowErrors[r.id]!.price}</div>}
                  </td>
                  <td style={cell}>
                    <input type="number" min={1} step="0.5" placeholder="—" value={r.offPeakPrice ?? ''} onChange={(e) => editField(r.id, 'offPeakPrice', e.target.value)} style={{ ...input, width: 76, ...errBorder(rowErrors[r.id]?.offPeakPrice) }} />
                    {rowErrors[r.id]?.offPeakPrice && <div style={errText}>{rowErrors[r.id]!.offPeakPrice}</div>}
                  </td>
                  {/* Les horaires ne se saisissent plus ici : ils viennent du club (onglet
                      Horaires des Réglages), sauf si ce terrain porte les siens.
                      ⚠️ On affiche la semaine RÉELLEMENT appliquée, repli compris — annoncer
                      « Horaires du club » sans dire lesquels ne renseigne sur rien, et un club
                      qui n'a encore rien réglé y lirait « fermé » alors qu'il vend. */}
                  <td style={cell}>
                    {/* Une ligne, jamais deux : « Lun-Dim 09:00-24:00 » (le cas de la plupart des
                        clubs) tient entier ; une semaine panachée est coupée plutôt que d'élargir
                        encore un tableau qui déborde déjà — le détail reste dans le dialogue. */}
                    {(() => {
                      const summary = weeklySummary(resolveWeeklyHours(clubHours, r.weeklyHours, { openHour: Number(r.openHour), closeHour: Number(r.closeHour) }));
                      return (
                        <div title={summary} style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.text, maxWidth: 200, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {summary}
                        </div>
                      );
                    })()}
                    <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginTop: 2, whiteSpace: 'nowrap' }}>
                      {r.weeklyHours ? (nounForms(r.clubSport.sport?.resourceNoun).feminine ? 'Cette ' : 'Ce ') + resourceWord(r.clubSport.sport?.resourceNoun) : 'Du club'}
                      {' · '}
                      <button
                        type="button" onClick={() => setHoursFor(r.id)}
                        aria-label={`Horaires — ${r.name}`}
                        style={{ background: 'none', border: 'none', padding: 0, color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12, textDecoration: 'underline' }}
                      >
                        {r.weeklyHours ? 'Modifier' : 'Personnaliser'}
                      </button>
                    </div>
                  </td>
                  <td style={cell}>
                    <select aria-label={`Départs — ${r.name}`} value={r.slotStepMin ?? ''} onChange={(e) => editStep(r.id, e.target.value)} style={{ ...input, width: 132 }}>
                      <option value="">{inheritedStep(r)}</option>
                      {STEP_OPTIONS.map((s) => <option key={s} value={s}>Toutes les {s} min</option>)}
                    </select>
                  </td>
                  <td style={cell}>
                    <button onClick={() => toggleActive(r)} style={{
                      border: 'none', cursor: 'pointer', borderRadius: 999, padding: '5px 12px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600,
                      background: r.isActive ? `${th.accent}22` : th.surface2, color: r.isActive ? (th.mode === 'floodlit' ? th.accentInk : th.ink) : th.textMute,
                    }}>{r.isActive ? 'Actif' : 'Inactif'}</button>
                  </td>
                  <td style={{ ...cell, textAlign: 'center', paddingLeft: 0, whiteSpace: 'nowrap' }}>
                    <button onClick={() => { setProfileFor(r); setProfileError(null); }} aria-label={`Fiche de ${r.name}`} title="Photo, description, partenaire"
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 6, borderRadius: 8, display: 'inline-flex', lineHeight: 0 }}>
                      <Icon name="camera" size={18} color={th.textFaint} />
                    </button>
                    <button onClick={() => setToDelete(r)} aria-label={`Supprimer ${r.name}`} title="Supprimer la ressource"
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 6, borderRadius: 8, display: 'inline-flex', lineHeight: 0 }}>
                      <Icon name="trash" size={18} color={th.textFaint} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      <div style={{ background: th.surface, borderRadius: 18, padding: 22, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
        <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 20, margin: '0 0 16px', color: th.text }}>Ajouter une ressource</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14 }}>
          {/* Même règle que la colonne du tableau : un club mono-sport n'a rien à choisir —
              un menu à une seule option ne fait que suggérer un choix qui n'existe pas. */}
          {showSport && (
            <label style={label}>Sport
              <select value={nr.clubSportId} onChange={(e) => { const s = sports.find((sp) => sp.id === e.target.value); setNr({ ...nr, clubSportId: e.target.value, surface: s?.sport.surfaces?.[0] ?? '' }); }} style={input}>
                {sports.map((s) => <option key={s.id} value={s.id}>{s.sport.name}</option>)}
              </select>
            </label>
          )}
          <label style={label}>Nom
            <input value={nr.name} onChange={(e) => { setNr({ ...nr, name: e.target.value }); clearCreateErr('name'); }} placeholder={`${resourceWord(sports.find((s) => s.id === nr.clubSportId)?.sport.resourceNoun, { capital: true })} 1`} style={{ ...input, width: 170, ...errBorder(createErrors.name) }} />
            {createErrors.name && <span style={errText}>{createErrors.name}</span>}
          </label>
          {surfacesFor(nr.clubSportId).length > 0 && (
            <label style={label}>Surface
              <select value={nr.surface} onChange={(e) => setNr({ ...nr, surface: e.target.value })} style={input}>
                <option value="">—</option>
                {surfacesFor(nr.clubSportId).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
          {sportHasTeams(sports.find((s) => s.id === nr.clubSportId)?.sport.key) && (
            <label style={label}>Couverture
              <select value={nr.coverage} onChange={(e) => setNr({ ...nr, coverage: e.target.value })} style={input}>
                {COVERAGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          {lightingFor(nr.clubSportId) && (
            <label style={{ ...label, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={nr.lighting} onChange={(e) => setNr({ ...nr, lighting: e.target.checked })} /> Éclairage
            </label>
          )}
          {sportHasTeams(sports.find((s) => s.id === nr.clubSportId)?.sport.key) && (
            <label style={label}>Format
              <select value={nr.format} onChange={(e) => setNr({ ...nr, format: e.target.value })} style={input}>
                {COURT_FORMATS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
          )}
          <label style={label}>€ créneau plein
            <input type="number" min={1} step="0.5" value={nr.price} onChange={(e) => { setNr({ ...nr, price: e.target.value }); clearCreateErr('price'); }} style={{ ...input, width: 90, ...errBorder(createErrors.price) }} />
            {createErrors.price && <span style={errText}>{createErrors.price}</span>}
          </label>
          <label style={label}>€ créneau creux
            <input type="number" min={1} step="0.5" placeholder="—" value={nr.offPeakPrice} onChange={(e) => { setNr({ ...nr, offPeakPrice: e.target.value }); clearCreateErr('offPeakPrice'); }} style={{ ...input, width: 90, ...errBorder(createErrors.offPeakPrice) }} />
            {createErrors.offPeakPrice && <span style={errText}>{createErrors.offPeakPrice}</span>}
          </label>
          {/* Plus de saisie d'horaires ici : un terrain neuf suit ceux du club. Il peut être
              détaché ensuite, depuis sa ligne dans le tableau. */}
          <label style={label}>Départs
            <select value={nr.slotStepMin} onChange={(e) => setNr({ ...nr, slotStepMin: e.target.value })} style={input}>
              <option value="">À la suite</option>
              {STEP_OPTIONS.map((s) => <option key={s} value={s}>Toutes les {s} min</option>)}
            </select>
          </label>
          <Btn onClick={create} disabled={creating || !nr.name.trim() || !nr.clubSportId} icon="plus">{creating ? 'Création…' : 'Créer'}</Btn>
        </div>
      </div>

      {toDelete && (
        <ConfirmDialog
          title="Supprimer la ressource"
          detail={toDelete.name}
          message="Cette action est définitive. Une ressource ayant déjà des réservations ne peut pas être supprimée — désactivez-la à la place."
          confirmLabel="Supprimer"
          cancelLabel="Annuler"
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setToDelete(null)}
        />
      )}

      {profileFor && (
        <CourtProfileStudio
          resource={profileFor}
          sponsors={sponsors}
          busy={profileBusy}
          error={profileError}
          onClose={() => setProfileFor(null)}
          onSubmit={submitProfile}
          onUploadPhoto={uploadProfilePhoto}
        />
      )}

      {hoursFor && (() => {
        const r = resources.find((x) => x.id === hoursFor);
        if (!r) return null;
        return (
          <CourtHoursDialog
            courtName={r.name}
            initial={r.weeklyHours}
            clubHours={clubHours}
            onClose={() => setHoursFor(null)}
            onSave={async (v) => {
              if (!clubId || !token) return;
              await api.adminUpdateResource(clubId, r.id, { weeklyHours: v }, token);
              await load();
            }}
          />
        );
      })()}
    </div>
  );
}

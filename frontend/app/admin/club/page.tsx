'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useState, useEffect, useCallback, useRef, CSSProperties } from 'react';
import { api, ClubPresentation, ClubPhoto, CustomAmenity, assetUrl } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { Btn, PillTabs } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ClubHouseSectionsCard } from '@/components/admin/ClubHouseSectionsCard';
import { AnnouncementsPanel } from '@/components/admin/club/AnnouncementsPanel';
import { SponsorsPanel } from '@/components/admin/club/SponsorsPanel';
import {
  AMENITIES, CUSTOM_AMENITY_ICONS, DEFAULT_CUSTOM_AMENITY_ICON,
  MAX_CUSTOM_AMENITIES, MAX_CUSTOM_AMENITY_LEN, foldAmenityLabel,
} from '@/lib/club/clubShowcase';
import type { IconName } from '@/components/ui/Icon';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { humanError } from '@/lib/errors';
import { weeklySummary, type WeeklyHours } from '@/lib/booking/openingHours';
import { SOCIAL_KINDS, SOCIAL_LABELS, SOCIAL_PLACEHOLDERS, socialDraftToLinks, socialLinksToDraft, type SocialKind } from '@/lib/club/socialLinks';
import { SocialGlyph } from '@/components/ui/SocialGlyph';

type ClubTabKey = 'presentation' | 'annonces' | 'partenaires';
const CLUB_TABS: { value: ClubTabKey; label: string }[] = [
  { value: 'presentation', label: 'Présentation' },
  { value: 'annonces', label: 'Annonces' },
  { value: 'partenaires', label: 'Partenaires' },
];
/** Onglet initial depuis l'URL — les ex-routes /admin/announcements et /admin/sponsors y redirigent. */
function parseClubTab(search: string): ClubTabKey {
  const raw = new URLSearchParams(search).get('tab');
  return CLUB_TABS.some((t) => t.value === raw) ? (raw as ClubTabKey) : 'presentation';
}

const MAX_PHOTOS = 12;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// ⚠️ UNE largeur pour les 3 onglets, sinon le titre et la rangée d'onglets sautent d'un
// onglet à l'autre. 720 px était une largeur de FORMULAIRE : elle laissait un tiers de
// l'écran vide à droite, coupait la galerie à 3 photos par rangée et la rangée « Sur
// place » à 3 cases. Les panneaux qui veulent rester étroits se cadrent eux-mêmes
// (`AnnouncementsPanel` porte son propre `maxWidth: 720`).
// ⚠️ 1400 et pas 1040 : le `<main>` de /admin n'a AUCUN plafond (Membres, Planning et
// Ressources prennent tout l'écran), donc un cadre fixe de 1040 px ne règle le vide à
// droite que sur un écran de 1440 — mesuré, il en laissait encore ~620 px sur 1920 et
// ~1260 px sur 2560. Le plafond existe quand même : passé ~1400 px ce sont les CHAMPS
// qui deviennent absurdes, pas les grilles.
const PAGE_MAX_W = 1400;
// Les champs de saisie, eux, gardent la mesure mesurée confortable (textarea ≈ 570 px) :
// au-delà on écrit sur 120 caractères par ligne. Seules les GRILLES (« Sur place »,
// services, galerie) profitent de toute la largeur — c'est la seule chose qui y gagne.
const FIELD_ROW_MAX_W = 1040;

// Page « Page club » : présentation longue + infos pratiques + galerie photos (max 12),
// affichées sur le Club-house public (teaser) et la page /club.
export default function AdminClubPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const admin = isClubAdmin(useAdminRole());
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [pres, setPres] = useState<ClubPresentation | null>(null);
  const [form, setForm] = useState({ presentationText: '', openingHoursText: '', contactPhone: '', contactEmail: '', foundedYear: '', amenities: [] as string[], customAmenities: [] as CustomAmenity[], socials: {} as Partial<Record<SocialKind, string>> });
  // Brouillon du service en cours de saisie — il ne rejoint `form` qu'au clic « Ajouter ».
  const [draft, setDraft] = useState('');
  const [draftIcon, setDraftIcon] = useState<IconName>(DEFAULT_CUSTOM_AMENITY_ICON);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ClubTabKey>('presentation');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ClubPhoto | null>(null);

  const labelStyle: CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 6 };
  const inputStyle: CSSProperties = { height: 46, padding: '0 14px', borderRadius: 12, background: th.bg, color: th.text, border: `1px solid ${th.line}`, fontFamily: th.fontUI, fontSize: 15 };
  const card: CSSProperties = { background: th.surface, borderRadius: 18, padding: 18, boxShadow: `inset 0 0 0 1px ${th.line}`, marginBottom: 16 };
  // Rangée d'actions d'une carte — mêmes valeurs que les onglets Annonces et Partenaires
  // de cette page (`rowBtn`/`arrow` d'AnnouncementsPanel) : un seul langage de bouton sur les 3.
  const rowBtn: CSSProperties = { border: `1px solid ${th.line}`, background: 'transparent', cursor: 'pointer', borderRadius: 9, padding: '6px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text };
  const arrow = (disabled: boolean): CSSProperties => ({ ...rowBtn, padding: '4px 9px', cursor: disabled ? 'default' : 'pointer', color: disabled ? th.textFaint : th.text });

  const applyPres = (p: ClubPresentation) => {
    setPres(p);
    setForm({
      presentationText: p.presentationText ?? '',
      openingHoursText: p.openingHoursText ?? '',
      contactPhone: p.contactPhone ?? '',
      contactEmail: p.contactEmail ?? '',
      foundedYear: p.foundedYear != null ? String(p.foundedYear) : '',
      amenities: p.amenities ?? [],
      customAmenities: p.customAmenities ?? [],
      socials: socialLinksToDraft(p.socialLinks),
    });
  };

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    try { setError(null); applyPres(await api.adminGetPresentation(clubId, token)); }
    catch (e) { setError(humanError(e)); }
    finally { setLoading(false); }
  }, [token, clubId]);

  useEffect(() => { if (ready && token && clubId) load(); }, [ready, token, clubId, load]);

  // Horaires réels du club, relus ici : `useClub()` sert le DTO PUBLIC, qui ne les porte pas
  // (même relecture que /admin/courts). Best-effort — leur absence n'empêche pas d'éditer la
  // présentation, elle retire seulement le rappel sous le champ « Horaires ».
  // ⚠️ ADMIN+ seulement : `adminGetClub` répond 403 au staff, et cette page tient à ne même
  // pas l'APPELER pour lui (garde explicitement testée, cf. la carte « Sections du Club-house »).
  const [clubHours, setClubHours] = useState<WeeklyHours | null>(null);
  useEffect(() => {
    if (!ready || !token || !clubId || !admin) return;
    api.adminGetClub(clubId, token).then((c) => setClubHours(c.weeklyHours)).catch(() => setClubHours(null));
  }, [ready, token, clubId, admin]);

  // Onglet initial depuis l'URL (?tab=), puis reflété — mécanique commune à /admin/settings et
  // /admin/packages, indispensable pour que les ex-routes puissent rediriger ici sans se perdre.
  useEffect(() => { setTab(parseClubTab(window.location.search)); }, []);
  const changeTab = (k: ClubTabKey) => {
    setTab(k);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url.toString());
  };

  const save = async () => {
    if (!token || !clubId) return;
    setSaving(true);
    try {
      setError(null);
      setSaved(false);
      applyPres(await api.adminUpdatePresentation(clubId, {
        presentationText: form.presentationText || null,
        openingHoursText: form.openingHoursText || null,
        contactPhone: form.contactPhone || null,
        contactEmail: form.contactEmail || null,
        foundedYear: form.foundedYear ? Number(form.foundedYear) : null,
        amenities: form.amenities,
        customAmenities: form.customAmenities,
        socialLinks: socialDraftToLinks(form.socials),
      }, token));
      setSaved(true);
    } catch (e) { setError((e as Error).message === 'VALIDATION_ERROR' ? 'Année de création invalide' : (e as Error).message); }
    finally { setSaving(false); }
  };

  const toggleAmenity = (key: string) => {
    setSaved(false);
    setForm((f) => ({ ...f, amenities: f.amenities.includes(key) ? f.amenities.filter((k) => k !== key) : [...f.amenities, key] }));
  };

  // ── Services propres au club ──────────────────────────────────────────────
  // Miroir du geste « Vos moyens à vous » (/admin/settings → Encaissement), à une différence
  // près : cette page enregistre sur clic explicite, donc l'ajout n'écrit que dans `form`.
  const customs = form.customAmenities;
  const draftLabel = draft.trim().replace(/\s+/g, ' ').slice(0, MAX_CUSTOM_AMENITY_LEN);
  const draftFold = foldAmenityLabel(draftLabel);
  const dupCustom = !!draftLabel && customs.some((c) => foldAmenityLabel(c.label) === draftFold);
  // Un libellé du catalogue retapé à la main donnerait deux « Parking » côte à côte : on renvoie
  // vers la case à cocher plutôt que de laisser passer le doublon.
  const dupCatalog = !!draftLabel && AMENITIES.some((a) => foldAmenityLabel(a.label) === draftFold);
  const customsFull = customs.length >= MAX_CUSTOM_AMENITIES;
  const canAddCustom = !!draftLabel && !dupCustom && !dupCatalog && !customsFull;

  const addCustom = () => {
    if (!canAddCustom) return;
    setSaved(false);
    setForm((f) => ({ ...f, customAmenities: [...f.customAmenities, { label: draftLabel, icon: draftIcon }] }));
    setDraft('');
    setDraftIcon(DEFAULT_CUSTOM_AMENITY_ICON);
  };

  const removeCustom = (label: string) => {
    setSaved(false);
    setForm((f) => ({ ...f, customAmenities: f.customAmenities.filter((c) => c.label !== label) }));
  };

  const photos = pres?.photos ?? [];
  const galleryFull = photos.length >= MAX_PHOTOS;

  const addPhoto = async (file: File | undefined) => {
    if (!file || !token || !clubId) return;
    if (!PHOTO_TYPES.includes(file.type)) { setError('Format d’image non supporté (JPEG, PNG ou WebP)'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Image trop lourde (5 Mo max)'); return; }
    setUploading(true);
    try {
      setError(null);
      await api.adminAddClubPhoto(clubId, file, undefined, token);
      await load();
    } catch (e) {
      setError((e as Error).message === 'PHOTO_LIMIT_REACHED' ? 'Maximum 12 photos' : (e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const saveCaption = async (p: ClubPhoto, caption: string) => {
    if (!token || !clubId || (p.caption ?? '') === caption) return;
    try { setError(null); await api.adminUpdateClubPhoto(clubId, p.id, { caption: caption || null }, token); await load(); }
    catch (e) { setError(humanError(e)); }
  };

  // Monte/descend une photo : échange les sortOrder des deux voisines (2 PATCH).
  const move = async (idx: number, dir: -1 | 1) => {
    if (!token || !clubId) return;
    const a = photos[idx], b = photos[idx + dir];
    if (!a || !b) return;
    try {
      setError(null);
      await api.adminUpdateClubPhoto(clubId, a.id, { sortOrder: b.sortOrder }, token);
      await api.adminUpdateClubPhoto(clubId, b.id, { sortOrder: a.sortOrder }, token);
      await load();
    } catch (e) { setError(humanError(e)); }
  };

  const removePhoto = async (p: ClubPhoto) => {
    if (!token || !clubId) return;
    try { setError(null); await api.adminDeleteClubPhoto(clubId, p.id, token); setConfirmDelete(null); await load(); }
    catch (e) { setError(humanError(e)); }
  };

  // Le chargement ne doit pas masquer les onglets : sinon « Annonces » et « Partenaires »
  // resteraient inatteignables tant que la présentation n'est pas revenue.
  const header = (
    <>
      <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: '0 0 8px', color: th.text }}>Page club</h1></AdminPageHeader>
      <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '0 0 18px' }}>Tout ce que voit le visiteur : présentation, annonces du kiosque et partenaires.</p>
      {/* Onglets : les 3 surfaces qui composaient la même page publique depuis 3 entrées de
          menu séparées, réunies le 2026-08-04. */}
      <PillTabs options={CLUB_TABS} value={tab} onChange={changeTab} />
    </>
  );

  if (tab === 'annonces') return <div style={{ maxWidth: PAGE_MAX_W }}>{header}<AnnouncementsPanel /></div>;
  if (tab === 'partenaires') return <div style={{ maxWidth: PAGE_MAX_W }}>{header}<SponsorsPanel /></div>;

  if (loading && !pres) {
    return <div style={{ maxWidth: PAGE_MAX_W }}>{header}<div style={{ fontFamily: th.fontUI, color: th.textFaint, padding: '32px 0' }}>Chargement…</div></div>;
  }

  return (
    <div style={{ maxWidth: PAGE_MAX_W }}>
      {header}
      <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '18px 0 22px' }}>Présentez votre club aux visiteurs : texte, horaires, contact et galerie photos (Club-house et page « Le club »).</p>

      {error && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}

      <div style={card}>
        <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 20, margin: '0 0 14px', color: th.text }}>Présentation</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Le texte libre et les informations pratiques se PARTAGENT la rangée : élargir la
              page sans ça donnerait un textarea de 1000 px (≈ 130 caractères par ligne, la
              pire mesure pour écrire), et une pile de champs courts occupant chacun une
              rangée entière. Sous ~680 px la rangée se replie et l'ordre de saisie est
              exactement celui d'avant. */}
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', maxWidth: FIELD_ROW_MAX_W }}>
            {/* Le textarea prend la hauteur de la colonne voisine (il grandit dans un label en
                colonne étirée). ⚠️ `flex: '1 0 auto'`, jamais `flex: 1` : ce dernier pose une
                base de 0, qui écrase la hauteur tirée de `rows` — replié sur téléphone, le champ
                retombait sous ses 6 lignes et le texte du club s'y trouvait coupé. */}
            <label style={{ ...labelStyle, flex: '2 1 340px' }}>
              Présentation du club
              <textarea aria-label="Présentation du club" value={form.presentationText} onChange={(e) => { setSaved(false); setForm({ ...form, presentationText: e.target.value }); }}
                placeholder="Racontez votre club : histoire, équipements, ambiance…" rows={6}
                style={{ ...inputStyle, flex: '1 0 auto', height: 'auto', padding: '12px 14px', resize: 'vertical', lineHeight: 1.5 }} />
            </label>
            <div style={{ flex: '1 1 300px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={labelStyle}>
                Horaires
                <input value={form.openingHoursText} onChange={(e) => { setSaved(false); setForm({ ...form, openingHoursText: e.target.value }); }} placeholder="Ex. Tous les jours 8h-22h" style={inputStyle} />
              </label>
              {/* ⚠️ DEUX horaires coexistent : ce texte libre (affiché aux visiteurs) et la grille
                  de Réglages › Horaires (qui décide de ce qui est réservable). Rien ne les tient
                  d'accord — un club qui change ses horaires réels continue d'afficher l'ancien
                  texte. On ne supprime pas le champ (il porte des nuances qu'une grille ne dit
                  pas : jours fériés, vacances…), mais la vérité machine est rappelée juste en
                  dessous, pour que la contradiction saute aux yeux au moment de l'écrire. */}
              <div style={{ marginTop: -8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, lineHeight: 1.5 }}>
                {/* ⚠️ Une semaine de club vide n'est pas une erreur : les horaires peuvent être
                    réglés terrain par terrain (`Club.weeklyHours` = défaut, `Resource.weeklyHours`
                    = exception). Afficher « — » laisserait croire à un club fermé. */}
                {clubHours && Object.keys(clubHours).length > 0
                  ? <>Vos créneaux réservables suivent <b style={{ color: th.textMute, fontWeight: 600 }}>{weeklySummary(clubHours)}</b>.</>
                  : <>Vos créneaux réservables suivent les horaires réglés <b style={{ color: th.textMute, fontWeight: 600 }}>ressource par ressource</b>.</>}
                {' '}Ce texte n’est qu’une présentation : il ne change rien à la grille.{' '}
                <a href="/admin/settings?tab=horaires" style={{ color: th.accentInk, fontWeight: 600 }}>Régler les horaires</a>
              </div>
              <label style={labelStyle}>
                Téléphone
                <input value={form.contactPhone} onChange={(e) => { setSaved(false); setForm({ ...form, contactPhone: e.target.value }); }} placeholder="05 65 …" type="tel" style={inputStyle} />
              </label>
              <label style={labelStyle}>
                Email de contact
                <input value={form.contactEmail} onChange={(e) => { setSaved(false); setForm({ ...form, contactEmail: e.target.value }); }} placeholder="contact@club.fr" type="email" style={inputStyle} />
              </label>
              <label style={{ ...labelStyle, maxWidth: 180 }}>
                Année de création
                <input value={form.foundedYear} onChange={(e) => { setSaved(false); setForm({ ...form, foundedYear: e.target.value.replace(/\D/g, '') }); }}
                  placeholder="Ex. 2021" inputMode="numeric" aria-label="Année de création" style={inputStyle} />
              </label>
            </div>
          </div>
          <div style={labelStyle}>
            Sur place (équipements & services)
            {/* ⚠️ Le pas de 200 px est déjà le bon à la largeur élargie — il n'y a rien à monter :
                **la gouttière compte**, et 5 colonnes demanderaient 5×200 + 4×8 = 1032 px pour
                1004 disponibles. On obtient donc 4 colonnes (8 cases = 2 rangées pleines) en
                large, et 3 sur une page repliée. Un pas de 215 px, essayé puis retiré, faisait
                tomber à 2 colonnes dès 1024 px sans rien gagner en large. Mesuré, pas déduit.
                `auto-fill`, jamais `auto-fit` : la largeur d'une case ne doit pas dépendre du
                nombre de cases cochables (même règle qu'au catalogue d'offres). */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8 }}>
              {AMENITIES.map((a) => (
                <label key={a.key} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '9px 11px', borderRadius: 11, background: th.bg, border: `1px solid ${th.line}`, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text }}>
                  <input type="checkbox" checked={form.amenities.includes(a.key)} onChange={() => toggleAmenity(a.key)} aria-label={a.label} />
                  <Icon name={a.icon} size={15} color={th.accentInk} />
                  {a.label}
                </label>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 6, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
            <h3 style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text, margin: '0 0 6px' }}>Vos services à vous</h3>
            <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '0 0 12px', maxWidth: 720 }}>
              Un service que la liste ne propose pas ? Choisissez son icône, nommez-le (« Sauna »,
              « Mur d’entraînement »…) : il rejoint la rangée « Sur place » comme les autres. {MAX_CUSTOM_AMENITIES} au maximum.
            </p>

            {/* Même grille que « Sur place » juste au-dessus : ces services rejoignent EXACTEMENT
                cette rangée-là sur la page publique, et une pile de bandeaux de 1000 px pour un
                mot de deux syllabes laissait la croix de retrait à l'autre bout de l'écran. */}
            {customs.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, marginBottom: 12 }}>
                {customs.map((c) => (
                  <div key={c.label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 11, background: th.bg, border: `1px solid ${th.line}` }}>
                    <Icon name={c.icon as IconName} size={15} color={th.accentInk} />
                    <span style={{ flex: 1, fontFamily: th.fontUI, fontSize: 14.5, color: th.text }}>{c.label}</span>
                    <button type="button" aria-label={`Retirer ${c.label}`} onClick={() => removeCustom(c.label)}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint, fontSize: 18, lineHeight: 1, padding: '0 2px' }}>×</button>
                  </div>
                ))}
              </div>
            )}

            {/* Le composeur est cadré à la largeur de sa palette (12 glyphes de 36 px + gouttières
                = 509 px) : laissé à 1000 px, il offrait un champ démesuré pour un nom de
                {MAX_CUSTOM_AMENITY_LEN} caractères et « Ajouter » partait à l'autre bout. */}
            <div style={{ maxWidth: 560 }}>
            {/* Palette fermée, AVANT le champ : le glyphe part avec le libellé, il n'y a rien à
                régler après coup — et « Ajouter » doit fermer la marche, pas précéder un réglage. */}
            <div role="radiogroup" aria-label="Icône du service" style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 10 }}>
              {CUSTOM_AMENITY_ICONS.map((name) => {
                const on = draftIcon === name;
                return (
                  <button key={name} type="button" role="radio" aria-checked={on} aria-label={`Icône ${name}`}
                    onClick={() => setDraftIcon(name)} disabled={customsFull}
                    style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10,
                      background: on ? `${th.accent}21` : th.bg, border: `1px solid ${on ? th.accent : th.line}`,
                      cursor: customsFull ? 'default' : 'pointer', opacity: customsFull ? 0.5 : 1, padding: 0 }}>
                    <Icon name={name} size={16} color={on ? th.accentInk : th.textMute} />
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
              <input type="text" value={draft} maxLength={MAX_CUSTOM_AMENITY_LEN} disabled={customsFull}
                aria-label="Nom du service"
                placeholder={customsFull ? `${MAX_CUSTOM_AMENITIES} services au maximum` : 'Ex. Sauna'}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
                style={{ ...inputStyle, flex: '1 1 200px', opacity: customsFull ? 0.5 : 1 }} />
              <button type="button" onClick={addCustom} disabled={!canAddCustom}
                style={{ height: 46, padding: '0 18px', border: 'none', borderRadius: 12, background: th.accent, color: th.onAccent,
                  cursor: canAddCustom ? 'pointer' : 'default', opacity: canAddCustom ? 1 : 0.45, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600 }}>
                Ajouter
              </button>
            </div>

            {(dupCustom || dupCatalog) && (
              <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '8px 0 0' }}>
                {dupCatalog ? `« ${draftLabel} » est déjà proposé ci-dessus — cochez la case.` : `« ${draftLabel} » est déjà dans la liste.`}
              </p>
            )}
            </div>
          </div>
          <div style={{ marginTop: 6, paddingTop: 16, borderTop: `1px solid ${th.line}` }}>
            <h3 style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text, margin: '0 0 6px' }}>Réseaux sociaux</h3>
            <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '0 0 12px', maxWidth: 720 }}>
              Collez l’adresse de vos pages : elles apparaissent dans « Nous suivre » sur la page Le club. Laissez vide ce que vous n’avez pas.
            </p>
            {/* Deux colonnes, même plafond que la rangée du dessus : une adresse de page tient
                en 40 caractères, un champ de 1000 px la noyait. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10, maxWidth: FIELD_ROW_MAX_W }}>
              {SOCIAL_KINDS.map((k) => (
                <label key={k} style={{ ...labelStyle, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <span style={{ width: 92, flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 7, color: th.text }}>
                    <SocialGlyph kind={k} size={16} color={th.accentInk} />{SOCIAL_LABELS[k]}
                  </span>
                  <input value={form.socials[k] ?? ''} aria-label={SOCIAL_LABELS[k]} placeholder={SOCIAL_PLACEHOLDERS[k]} inputMode="url"
                    onChange={(e) => { setSaved(false); setForm({ ...form, socials: { ...form.socials, [k]: e.target.value } }); }}
                    style={{ ...inputStyle, flex: 1, minWidth: 0, height: 40, fontSize: 14 }} />
                </label>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
            <Btn onClick={save} icon="check" disabled={saving}>{saving ? '…' : 'Enregistrer'}</Btn>
            {saved && <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.textMute }}>✓ Enregistré</span>}
          </div>
        </div>
      </div>

      <div style={card}>
        <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 20, margin: '0 0 4px', color: th.text }}>Galerie ({photos.length}/{MAX_PHOTOS})</h2>
        <p style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '0 0 14px' }}>Les 3 premières photos apparaissent sur le Club-house ; toutes sur la page « Le club ».</p>

        {/* Même pas que la rangée « Sur place » : 4 vignettes par rangée sur la page élargie,
            donc 12 photos en 3 rangées pleines — à 180 px on obtenait 5 colonnes (5+5+2), et
            une vignette plus étroite qu'avant l'élargissement. */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
          {photos.map((p, idx) => (
            <div key={p.id} style={{ background: th.bg, borderRadius: 12, overflow: 'hidden', border: `1px solid ${th.line}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {/* 130 px, pas 110 : la vignette s'étant élargie de ~180 à ~240 px, la hauteur suit
                  pour garder la même proportion — sinon la photo du club est recadrée plus serré
                  qu'avant, juste parce qu'on a élargi la page. */}
              <img src={assetUrl(p.url) ?? ''} alt={p.caption ?? ''} style={{ width: '100%', height: 130, objectFit: 'cover', display: 'block' }} />
              <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <input defaultValue={p.caption ?? ''} placeholder="Légende…" aria-label={`Légende de la photo ${idx + 1}`}
                  onBlur={(e) => saveCaption(p, e.target.value.trim())}
                  style={{ ...inputStyle, height: 34, fontSize: 13, padding: '0 10px' }} />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => move(idx, -1)} disabled={idx === 0} aria-label={`Monter la photo ${idx + 1}`} style={arrow(idx === 0)}>↑</button>
                  <button onClick={() => move(idx, 1)} disabled={idx === photos.length - 1} aria-label={`Descendre la photo ${idx + 1}`} style={arrow(idx === photos.length - 1)}>↓</button>
                  <button onClick={() => setConfirmDelete(p)} aria-label={`Supprimer la photo ${idx + 1}`}
                    style={{ ...rowBtn, marginLeft: 'auto', padding: '4px 10px', color: ACCENTS.coral }}>Supprimer</button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Input natif CACHÉ + bouton maison : le contrôle « Choisir un fichier / Aucun fichier
            choisi » du navigateur était le dernier du site à s'afficher tel quel — les 11 autres
            imports d'image passent déjà par ce motif (SettingsIdentity, SponsorsPanel, LogoStudio…). */}
        <div style={{ marginTop: 14 }}>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Ajouter une photo"
            style={{ display: 'none' }}
            onChange={(e) => addPhoto(e.target.files?.[0])} />
          <Btn variant="surface" icon="plus" disabled={uploading || galleryFull} onClick={() => fileRef.current?.click()}>
            {uploading ? 'Envoi…' : 'Ajouter une photo'}
          </Btn>
          <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, marginTop: 6 }}>
            {galleryFull ? `Maximum ${MAX_PHOTOS} photos — supprimez-en une pour en ajouter.` : 'JPEG, PNG ou WebP · 5 Mo max'}
          </div>
        </div>
      </div>

      {admin && token && clubId && <ClubHouseSectionsCard clubId={clubId} token={token} />}

      {confirmDelete && (
        <ConfirmDialog
          title="Supprimer la photo ?"
          message="La photo sera retirée de la galerie et son fichier supprimé."
          confirmLabel="Supprimer"
          cancelLabel="Retour"
          onConfirm={() => removePhoto(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

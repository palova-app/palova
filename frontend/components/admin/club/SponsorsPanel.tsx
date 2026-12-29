'use client';
import { useState, useEffect, useCallback, useRef, CSSProperties } from 'react';
import { api, assetUrl, Sponsor, SponsorBody } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { Btn, Chip } from '@/components/ui/atoms';
import { DateField } from '@/components/ui/DateField';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DialogShell } from '@/components/ui/DialogShell';
import { useDirtyForm } from '@/lib/hooks/useDirtyForm';
import { humanError } from '@/lib/errors';

const EMPTY = { name: '', logoUrl: '', linkUrl: '', sortOrder: '0', isActive: true, offerText: '', offerCode: '', offerUntil: '', pinned: false };
const LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

// Panneau « Partenaires » — ex-page /admin/sponsors, absorbée le 2026-08-04 par l'onglet
// « Partenaires » de /admin/club.
export function SponsorsPanel() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const [items, setItems]     = useState<Sponsor[]>([]);
  const [form, setForm]       = useState(EMPTY);
  const [editId, setEditId]   = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError]     = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [open, setOpen]       = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Sponsor | null>(null);
  const logoFileRef = useRef<HTMLInputElement>(null);
  // `open ? form : null` : le formulaire ferme (`open=false`) doit réarmer la garde, sinon
  // l'instantané resterait celui pris à la toute première ouverture (cf. useDirtyForm.ts).
  const dirty = useDirtyForm(open ? form : null);

  const cell: CSSProperties = { padding: '12px 14px', fontFamily: th.fontUI, fontSize: 14, color: th.text };
  const labelStyle: CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 6 };
  const inputStyle: CSSProperties = { height: 46, padding: '0 14px', borderRadius: 12, background: th.bg, color: th.text, border: `1px solid ${th.line}`, fontFamily: th.fontUI, fontSize: 15 };
  const checkboxLabel: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text, cursor: 'pointer' };

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    try { setError(null); setItems(await api.adminGetSponsors(clubId, token)); }
    catch (e) { setError(humanError(e)); }
    finally { setLoading(false); }
  }, [token, clubId]);

  useEffect(() => { if (ready && token && clubId) load(); }, [ready, token, clubId, load]);

  const resetForm = () => { setForm(EMPTY); setEditId(null); setFormError(null); };

  // Upload du logo depuis l'ordinateur (comme la photo de profil) : on stocke le chemin renvoyé dans form.logoUrl.
  // Erreur dans formError (pas error) : ce champ ne vit que dans le dialogue, un bandeau de page serait derrière le voile.
  const pickLogo = async (file: File | undefined) => {
    if (!file || !token || !clubId) return;
    if (!LOGO_TYPES.includes(file.type)) { setFormError('Format d’image non supporté (JPEG, PNG ou WebP)'); return; }
    if (file.size > MAX_LOGO_BYTES) { setFormError('Image trop lourde (2 Mo max)'); return; }
    setFormError(null);
    setUploading(true);
    try {
      const { logoUrl } = await api.uploadSponsorLogo(clubId, file, token);
      setForm((f) => ({ ...f, logoUrl }));
    } catch (e) { setFormError(humanError(e)); }
    finally { setUploading(false); }
  };

  const submit = async () => {
    if (!token || !clubId || !form.name.trim() || !form.logoUrl.trim()) return;
    setSaving(true);
    const body: SponsorBody = {
      name: form.name.trim(),
      logoUrl: form.logoUrl.trim(),
      linkUrl: form.linkUrl.trim() || null,
      sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
      isActive: form.isActive,
      offerText: form.offerText.trim(),
      offerCode: form.offerCode.trim(),
      offerUntil: form.offerUntil,
      pinned: form.pinned,
    };
    try {
      setFormError(null);
      if (editId) await api.adminUpdateSponsor(clubId, editId, body, token);
      else await api.adminCreateSponsor(clubId, body, token);
      resetForm();
      setOpen(false);
      await load();
    } catch (e) { setFormError(humanError(e)); }
    finally { setSaving(false); }
  };

  const startEdit = (s: Sponsor) => {
    setEditId(s.id);
    setForm({
      name: s.name, logoUrl: s.logoUrl, linkUrl: s.linkUrl ?? '',
      sortOrder: String(s.sortOrder), isActive: s.isActive,
      offerText: s.offerText ?? '', offerCode: s.offerCode ?? '',
      offerUntil: s.offerUntil?.slice(0, 10) ?? '', pinned: s.pinned,
    });
    setFormError(null);
    setOpen(true);
  };

  const remove = async (s: Sponsor) => {
    if (!token || !clubId) return;
    try { setError(null); await api.adminDeleteSponsor(clubId, s.id, token); if (editId === s.id) { resetForm(); setOpen(false); } await load(); }
    catch (e) { setError(humanError(e)); }
  };

  const canSubmit = !!form.name.trim() && !!form.logoUrl.trim();

  return (
    // Largeur de TABLEAU, pas de formulaire (cf. le commentaire de /admin/club) : le dialogue
    // d'édition, lui, garde ses 560 px.
    <div style={{ maxWidth: 1040 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '0 0 22px' }}>Mettez en avant les sponsors et partenaires du club, classés par ordre d&apos;affichage.</p>
        </div>
        <Btn icon="plus" onClick={() => { resetForm(); setOpen(true); }}>Nouveau partenaire</Btn>
      </div>

      {error && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}

      {open && (
        <DialogShell
          title={editId ? 'Modifier le partenaire' : 'Nouveau partenaire'}
          width={560}
          dirty={dirty}
          error={formError}
          onClose={() => { resetForm(); setOpen(false); }}
          footer={(requestClose) => <>
            <Btn onClick={submit} icon={editId ? 'check' : 'plus'} disabled={saving || !canSubmit}>{saving ? '…' : editId ? 'Enregistrer' : 'Ajouter'}</Btn>
            <Btn variant="ghost" onClick={requestClose} disabled={saving}>Annuler</Btn>
          </>}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ ...labelStyle, flex: 1, minWidth: 220 }}>
                Nom *
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom du partenaire" style={inputStyle} />
              </label>
              <div style={{ ...labelStyle, flex: 1, minWidth: 220 }}>
                Logo *
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {form.logoUrl
                    ? <img src={assetUrl(form.logoUrl) ?? undefined} alt="Logo du partenaire" style={{ height: 46, width: 46, objectFit: 'contain', borderRadius: 10, background: '#fff', border: `1px solid ${th.line}`, padding: 4, boxSizing: 'border-box', flexShrink: 0 }} />
                    : <span style={{ height: 46, width: 46, borderRadius: 10, border: `1px dashed ${th.line}`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: th.textFaint, flexShrink: 0 }}>—</span>}
                  <input ref={logoFileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }}
                    aria-label="Choisir un logo" onChange={(e) => { pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
                  <Btn variant="ghost" onClick={() => logoFileRef.current?.click()} disabled={uploading}>
                    {uploading ? 'Envoi…' : form.logoUrl ? 'Changer le logo' : 'Choisir un fichier'}
                  </Btn>
                </div>
                <span style={{ fontWeight: 400, color: th.textFaint, fontSize: 12 }}>JPEG, PNG ou WebP · 2 Mo max</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ ...labelStyle, flex: 1, minWidth: 220 }}>
                Lien (optionnel)
                <input value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="https://…" type="url" style={inputStyle} />
              </label>
              <label style={{ ...labelStyle, width: 140 }}>
                Ordre d&apos;affichage
                <input value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} type="number" style={inputStyle} />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label style={{ ...labelStyle, flex: 1, minWidth: 220 }}>
                Offre (optionnel)
                <input value={form.offerText} onChange={(e) => setForm({ ...form, offerText: e.target.value })} placeholder="−10 % sur les raquettes en boutique" style={inputStyle} />
              </label>
              <label style={{ ...labelStyle, width: 160 }}>
                Code promo
                <input value={form.offerCode} onChange={(e) => setForm({ ...form, offerCode: e.target.value })} placeholder="TPC10" style={inputStyle} />
              </label>
              <label style={{ ...labelStyle, width: 200 }}>
                Offre valable jusqu&apos;au
                <DateField value={form.offerUntil} onChange={(d) => setForm({ ...form, offerUntil: d })} width="100%" />
              </label>
            </div>
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 2 }}>
              <label style={checkboxLabel}>
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} style={{ width: 18, height: 18, accentColor: th.accent }} />
                Actif
              </label>
              <label style={checkboxLabel}>
                <input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} style={{ width: 18, height: 18, accentColor: th.accent }} />
                À la une (grande carte en tête de section)
              </label>
            </div>
          </div>
        </DialogShell>
      )}

      {loading ? (
        <div style={{ padding: '32px 0', fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</div>
      ) : (
        <div style={{ overflowX: 'auto', borderRadius: 18, background: th.surface, boxShadow: `inset 0 0 0 1px ${th.line}` }}>
          {/* Colonnes calibrées : tout l'espace libre va à « Offre », la seule élastique. Sans
              ça « Ordre » s'étalait et poussait les actions hors du cadre.
              ⚠️ Cinq colonnes, plus six : le statut a rejoint les chips sous le nom (voir plus
              bas) — une colonne de 92 px pour une pastille de deux états, c'était la place qui
              manquait à « Offre » et aux actions. */}
          {/* ⚠️ 640 px, MESURÉ : c'est ce qui reste à la colonne centrale sur une fenêtre de
              ~970 px, barre de gauche dépliée. Au-dessus, « Supprimer » repassait sous la
              barre de défilement horizontale — le défaut d'origine. */}
          <table style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 96 }} />
              <col style={{ width: 186 }} />
              <col />
              <col style={{ width: 66 }} />
              <col style={{ width: 186 }} />
            </colgroup>
            <thead>
              <tr style={{ borderBottom: `1px solid ${th.line}`, textAlign: 'left' }}>
                {['Logo', 'Partenaire', 'Offre', 'Ordre', ''].map((h, i) => (
                  <th key={i} style={{ padding: '12px 14px', fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.3, color: th.textMute }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={5} style={{ ...cell, textAlign: 'center', color: th.textFaint, padding: '28px 16px' }}>Aucun partenaire pour l&apos;instant.</td></tr>}
              {items.map((s) => (
                <tr key={s.id} style={{ borderBottom: `1px solid ${th.line}` }}>
                  <td style={cell}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(s.logoUrl) ?? undefined} alt={s.name} style={{ height: 36, width: 'auto', maxWidth: 68, objectFit: 'contain', borderRadius: 6, display: 'block' }} />
                  </td>
                  <td style={{ ...cell, fontWeight: 600 }}>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                    {/* Les chips SOUS le nom, jamais à sa suite : accolées, elles repoussaient
                        le nom sur deux lignes. « Actif » y rejoint « À la une » — deux états du
                        même partenaire, ils se lisent ensemble. */}
                    <div style={{ marginTop: 5, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {s.isActive ? <Chip tone="accent">Actif</Chip> : <Chip tone="line">Inactif</Chip>}
                      {s.pinned && <Chip tone="accent">À la une</Chip>}
                    </div>
                  </td>
                  <td style={{ ...cell, color: th.textMute, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.offerText ?? '—'}{s.offerCode ? ` · ${s.offerCode}` : ''}
                    {s.offerUntil ? ` · jusqu'au ${new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(s.offerUntil))}` : ''}
                  </td>
                  <td style={{ ...cell, color: th.textMute }}>{s.sortOrder}</td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button onClick={() => startEdit(s)} style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: 'pointer', borderRadius: 9, padding: '6px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text }}>Modifier</button>
                      <button onClick={() => setPendingDelete(s)} style={{ border: `1px solid ${th.line}`, background: 'transparent', cursor: 'pointer', borderRadius: 9, padding: '6px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: ACCENTS.coral }}>Supprimer</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Supprimer ce partenaire ?"
          detail={pendingDelete.name}
          message="Cette action est définitive."
          confirmLabel="Supprimer"
          onConfirm={() => { const s = pendingDelete; setPendingDelete(null); remove(s); }}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';

import { useCallback, useEffect, useState, CSSProperties } from 'react';
import { api, ClubAdminDetail, ClubPageKind, AdminFaqItem, AdminSocleFaqEntry } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { ACCENTS, type Theme } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Markdown } from '@/components/ui/Markdown';
import { humanError } from '@/lib/errors';

const KINDS: { key: ClubPageKind; label: string; path: string }[] = [
  { key: 'MENTIONS_LEGALES', label: 'Mentions légales', path: '/mentions-legales' },
  { key: 'CGV', label: 'CGV', path: '/cgv' },
  { key: 'CONFIDENTIALITE', label: 'Confidentialité', path: '/confidentialite' },
  { key: 'OFFRES', label: 'Nos offres', path: '/offres' },
];

type Tab = 'legal' | ClubPageKind | 'faq';

const card = (th: Theme): CSSProperties => ({ background: th.surface, borderRadius: 18, padding: 22, boxShadow: th.shadowSoft });
const inputStyle = (th: Theme): CSSProperties => ({
  width: '100%', boxSizing: 'border-box', height: 46, padding: '0 14px', borderRadius: 12,
  border: `1px solid ${th.line}`, background: th.bg, color: th.text, fontFamily: th.fontUI, fontSize: 15,
});
const areaStyle = (th: Theme): CSSProperties => ({
  width: '100%', boxSizing: 'border-box', minHeight: 320, padding: 14, borderRadius: 12,
  border: `1px solid ${th.line}`, background: th.bg, color: th.text, fontFamily: th.fontMono, fontSize: 13.5, lineHeight: 1.6, resize: 'vertical',
});
const labelStyle = (th: Theme): CSSProperties => ({ fontSize: 12.5, fontWeight: 600, color: th.textMute, display: 'block', marginBottom: 6 });

export default function AdminPagesPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club: hostClub } = useClub();
  const clubId = hostClub?.id;
  const admin = isClubAdmin(useAdminRole());
  const [tab, setTab] = useState<Tab>('legal');
  const [loading, setLoading] = useState(true);

  const [club, setClub] = useState<ClubAdminDetail | null>(null);
  const [pages, setPages] = useState<Record<string, { bodyMarkdown: string; published: boolean; updatedAt: string | null }>>({});
  const [faq, setFaq] = useState<AdminFaqItem[]>([]);

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    try {
      const [c, ps, fs] = await Promise.all([
        api.adminGetClub(clubId, token),
        api.adminGetPages(clubId, token),
        api.adminGetFaq(clubId, token),
      ]);
      setClub(c);
      const map: Record<string, { bodyMarkdown: string; published: boolean; updatedAt: string | null }> = {};
      for (const p of ps) map[p.kind] = { bodyMarkdown: p.bodyMarkdown, published: p.published, updatedAt: p.updatedAt };
      setPages(map);
      setFaq(fs);
    } finally { setLoading(false); }
  }, [token, clubId]);

  useEffect(() => { if (ready && token && clubId && admin) load(); }, [ready, token, clubId, admin, load]);

  if (!admin) {
    return <div style={{ padding: 24, fontFamily: th.fontUI, color: th.textMute }}>Cette page est réservée aux administrateurs du club.</div>;
  }

  if (!ready || loading || !club || !clubId || !token) {
    return <p style={{ color: th.textFaint, fontFamily: th.fontUI }}>Chargement…</p>;
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'legal', label: 'Coordonnées légales' },
    ...KINDS.map((k) => ({ key: k.key as Tab, label: k.label })),
    { key: 'faq', label: 'FAQ' },
  ];

  return (
    <div style={{ maxWidth: 820, fontFamily: th.fontUI }}>
      <AdminPageHeader><h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 4px', color: th.text }}>Contenu & mentions légales</h1></AdminPageHeader>
      <p style={{ color: th.textMute, margin: '0 0 18px', fontSize: 14 }}>
        Renseignez vos coordonnées légales, puis publiez vos pages. Un modèle Palova pré-rempli vous évite la page blanche.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 20 }}>
        {tabs.map((t) => {
          const active = t.key === tab;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} style={{
              border: 'none', cursor: 'pointer', borderRadius: 10, padding: '8px 14px',
              fontFamily: th.fontUI, fontWeight: active ? 700 : 500, fontSize: 14,
              background: active ? th.accent : th.surface2, color: active ? th.onAccent : th.textMute,
            }}>{t.label}</button>
          );
        })}
      </div>

      {tab === 'legal' && <LegalForm clubId={clubId} token={token} club={club} onSaved={load} />}
      {KINDS.map((k) => tab === k.key && (
        <PageEditor key={k.key} clubId={clubId} token={token} kind={k.key} path={k.path}
          initial={pages[k.key]} onSaved={load} />
      ))}
      {tab === 'faq' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <SocleFaqPanel clubId={clubId} token={token} />
          <FaqEditor clubId={clubId} token={token} items={faq} onChanged={load} />
        </div>
      )}
    </div>
  );
}

// --- Coordonnées légales ---

function LegalForm({ clubId, token, club, onSaved }: { clubId: string; token: string; club: ClubAdminDetail; onSaved: () => void }) {
  const { th } = useTheme();
  const [f, setF] = useState({
    legalEntityName: club.legalEntityName ?? '', legalForm: club.legalForm ?? '', siret: club.siret ?? '',
    vatNumber: club.vatNumber ?? '', legalRepresentative: club.legalRepresentative ?? '',
    legalEmail: club.legalEmail ?? '', legalPhone: club.legalPhone ?? '',
    address: club.address ?? '', city: club.city ?? '',
    mediatorName: club.mediatorName ?? '', mediatorUrl: club.mediatorUrl ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upd = (k: keyof typeof f, v: string) => { setSaved(false); setF((s) => ({ ...s, [k]: v })); };

  const save = async () => {
    setSaving(true); setError(null);
    try { await api.adminUpdateClub(clubId, f, token); setSaved(true); onSaved(); }
    catch (e) { setError(humanError(e)); }
    finally { setSaving(false); }
  };

  const fields: [keyof typeof f, string, string?][] = [
    ['legalEntityName', 'Raison sociale', 'Padel Arena SAS'],
    ['legalForm', 'Forme juridique', 'SAS, SARL, association loi 1901…'],
    ['siret', 'SIRET'],
    ['vatNumber', 'TVA intracommunautaire'],
    ['legalRepresentative', 'Directeur de la publication'],
    ['legalEmail', 'E-mail de contact', 'contact@votreclub.fr'],
    ['legalPhone', 'Téléphone'],
    ['address', 'Adresse'],
    ['city', 'Ville'],
    ['mediatorName', 'Médiateur de la consommation', 'ex. CM2C — la loi vous impose d’en désigner un pour vendre à des particuliers, mais Palova ne bloque pas l’encaissement en ligne pour ce champ'],
    ['mediatorUrl', 'Site du médiateur', 'https://…'],
  ];

  return (
    <div style={card(th)}>
      <p style={{ color: th.textMute, fontSize: 13.5, margin: '0 0 16px' }}>
        Ces informations alimentent automatiquement vos mentions légales et les modèles de CGV / confidentialité.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
        {fields.map(([k, label, ph]) => (
          <label key={k}>
            <span style={labelStyle(th)}>{label}</span>
            <input value={f[k]} placeholder={ph} onChange={(e) => upd(k, e.target.value)} style={inputStyle(th)} />
          </label>
        ))}
      </div>
      {error && <p style={{ color: th.danger, fontSize: 13, marginTop: 12 }}>{error}</p>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 18 }}>
        <Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        {saved && <span style={{ color: th.accentInk, fontSize: 14, fontWeight: 600 }}>Enregistré ✓</span>}
      </div>
    </div>
  );
}

// --- Éditeur d'une page (markdown) ---

function PageEditor({ clubId, token, kind, path, initial, onSaved }: {
  clubId: string; token: string; kind: ClubPageKind; path: string;
  initial?: { bodyMarkdown: string; published: boolean; updatedAt: string | null }; onSaved: () => void;
}) {
  const { th } = useTheme();
  const [body, setBody] = useState(initial?.bodyMarkdown ?? '');
  const [published, setPublished] = useState(initial?.published ?? false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingTpl, setLoadingTpl] = useState(false);
  const [confirmPrefill, setConfirmPrefill] = useState(false);

  const doPrefill = async () => {
    setLoadingTpl(true); setError(null);
    try { const { bodyMarkdown } = await api.adminGetPageTemplate(clubId, kind, token); setBody(bodyMarkdown); setSaved(false); }
    catch (e) { setError(humanError(e)); }
    finally { setLoadingTpl(false); }
  };
  const prefill = () => { if (body.trim()) setConfirmPrefill(true); else doPrefill(); };

  const save = async () => {
    if (!body.trim()) { setError('Le contenu ne peut pas être vide.'); return; }
    setSaving(true); setError(null);
    try { await api.adminPutPage(clubId, kind, { bodyMarkdown: body, published }, token); setSaved(true); onSaved(); }
    catch (e) { setError(humanError(e)); }
    finally { setSaving(false); }
  };

  return (
    <div style={card(th)}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <Btn variant="surface" icon="bolt" onClick={prefill} disabled={loadingTpl}>
          {loadingTpl ? 'Chargement…' : 'Pré-remplir avec le modèle Palova'}
        </Btn>
        <a href={path} target="_blank" rel="noreferrer" style={{ color: th.accentInk, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}>
          Aperçu public ↗
        </a>
      </div>
      <p style={{ color: th.textFaint, fontSize: 12.5, margin: '0 0 10px' }}>
        Format Markdown : <code># Titre</code>, <code>## Sous-titre</code>, <code>**gras**</code>, listes avec <code>-</code>.
      </p>
      <textarea value={body} onChange={(e) => { setBody(e.target.value); setSaved(false); }} style={areaStyle(th)} />
      {error && <p style={{ color: th.danger, fontSize: 13, marginTop: 10 }}>{error}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginTop: 16 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, color: th.text }}>
          <input type="checkbox" checked={published} onChange={(e) => { setPublished(e.target.checked); setSaved(false); }} />
          Publiée (visible du public)
        </label>
        <Btn onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        {saved && <span style={{ color: th.accentInk, fontSize: 14, fontWeight: 600 }}>Enregistré ✓</span>}
        {initial?.updatedAt && (
          <span style={{ color: th.textFaint, fontSize: 12.5, marginLeft: 'auto' }}>
            MAJ {new Date(initial.updatedAt).toLocaleDateString('fr-FR')}
          </span>
        )}
      </div>
      {confirmPrefill && (
        <ConfirmDialog
          title="Remplacer le contenu ?"
          message="Le contenu actuel sera remplacé par le modèle Palova."
          confirmLabel="Remplacer"
          onConfirm={() => { setConfirmPrefill(false); doPrefill(); }}
          onCancel={() => setConfirmPrefill(false)}
        />
      )}
    </div>
  );
}

// --- Réponses fournies par Palova (surcharge du socle) ---

const SOCLE_STATE_LABEL: Record<AdminSocleFaqEntry['state'], string> = {
  PALOVA: 'Réponse de Palova', CLUB: 'Réponse du club', MASQUEE: 'Masquée', A_REMPLIR: 'À compléter',
};

/**
 * Les réponses du socle Palova applicables à ce club (déjà conditionnées par ses
 * réglages), avec deux gestes par ligne : Masquer/Réafficher, Réécrire. Aucune
 * suppression possible ici — « rendre la main » efface juste la surcharge du club.
 *
 * ⚠️ La réponse est AFFICHÉE, et « Réécrire » PART DE SON TEXTE. Le champ s'ouvrait
 * vide et la carte ne montrait rien : le club ne pouvait ni lire sa propre page
 * « Aide » depuis l'écran qui l'édite, ni ajuster une phrase — il fallait tout
 * réécrire de mémoire.
 * ⚠️ Mais le texte de Palova est VIVANT (il se réécrit avec les réglages du club :
 * fenêtre de réservation, délai d'annulation, coordonnées) et enregistré il est FIGÉ.
 * Pré-remplir fait de ce gel le chemin par défaut — d'où la ligne qui le dit sous le
 * champ, et « Rendre la main à Palova » offert PENDANT l'édition (le seul retour en
 * arrière). ⚠️ Rien de tout ça sur une question « À compléter » : Palova n'y a aucune
 * réponse (`answer: () => ''`), il n'y a ni texte à reprendre ni réglage à suivre.
 */
function SocleFaqPanel({ clubId, token }: { clubId: string; token: string }) {
  const { th } = useTheme();
  const [entries, setEntries] = useState<AdminSocleFaqEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setEntries(await api.adminGetSocleFaq(clubId, token)); }
    catch (e) { setError(humanError(e)); }
  }, [clubId, token]);

  useEffect(() => { load(); }, [load]);

  const toggleHidden = async (entry: AdminSocleFaqEntry) => {
    setBusyId(entry.id); setError(null);
    try {
      if (entry.state === 'MASQUEE') await api.adminClearSocleOverride(clubId, entry.id, token);
      else await api.adminSetSocleOverride(clubId, entry.id, { published: false }, token);
      await load();
    } catch (e) { setError(humanError(e)); }
    finally { setBusyId(null); }
  };

  // Le texte AFFICHÉ, quel qu'il soit : celui du club s'il a déjà réécrit, sinon celui
  // de Palova. Une question « À compléter » n'en a aucun — le champ s'ouvre vide.
  const startEdit = (entry: AdminSocleFaqEntry) => { setEditingId(entry.id); setDraft(entry.answer); setError(null); };

  const saveEdit = async (entry: AdminSocleFaqEntry) => {
    if (!draft.trim()) { setError('La réponse ne peut pas être vide.'); return; }
    setBusyId(entry.id); setError(null);
    try {
      await api.adminSetSocleOverride(clubId, entry.id, { answerMarkdown: draft, published: true }, token);
      setEditingId(null);
      await load();
    } catch (e) { setError(humanError(e)); }
    finally { setBusyId(null); }
  };

  const clearOverride = async (entry: AdminSocleFaqEntry) => {
    setBusyId(entry.id); setError(null);
    try { await api.adminClearSocleOverride(clubId, entry.id, token); setEditingId(null); await load(); }
    catch (e) { setError(humanError(e)); }
    finally { setBusyId(null); }
  };

  if (!entries) return <p style={{ color: th.textFaint, fontSize: 13.5 }}>Chargement…</p>;

  // Une rubrique = un titre, même si le socle venait un jour à les entrelacer (le Map
  // garde le premier ordre d'apparition) : les cartes portent maintenant leur réponse,
  // et 80 cartes à la file sans repère ne se parcourent plus.
  const groups = new Map<string, AdminSocleFaqEntry[]>();
  for (const e of entries) groups.set(e.category, [...(groups.get(e.category) ?? []), e]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px', color: th.text }}>Réponses fournies par Palova</h2>
        <p style={{ margin: 0, fontSize: 13.5, color: th.textMute }}>
          Un socle de questions, déjà à jour avec vos réglages, s’affiche d’office sur votre page « Aide ». Vous pouvez masquer une réponse
          ou la réécrire à votre façon — elle garde sa place dans la rubrique.
        </p>
      </div>

      {error && <p style={{ color: th.danger, fontSize: 13, margin: 0 }}>{error}</p>}

      {[...groups.entries()].map(([category, items]) => (
        <section key={category} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ fontSize: 12.5, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.5, margin: '10px 0 0' }}>
            {category}
          </h3>

          {items.map((entry) => (
            <div key={entry.id} style={card(th)}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
                <span style={{ fontWeight: 600, color: th.text, fontSize: 15.5 }}>{entry.question}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.3 }}>
                  {SOCLE_STATE_LABEL[entry.state]}
                </span>
              </div>

              {/* Ce que lit le joueur, rendu comme il le lit. Masquée : le texte reste
                  montré, en retrait — c'est ce qui reviendrait si on le réaffichait.
                  ⚠️ Rien pendant l'édition : le champ porte DÉJÀ ce texte, l'afficher
                  au-dessus le donnait à lire deux fois et doublait la hauteur de la carte. */}
              {editingId === entry.id ? null : entry.answer.trim() ? (
                <div style={{ marginTop: 8, opacity: entry.state === 'MASQUEE' ? 0.55 : 1 }}>
                  <Markdown>{entry.answer}</Markdown>
                </div>
              ) : (
                /* Une ligne, pas deux : ces questions arrivent en bloc (toute la rubrique
                   « Venir au club »), et la même phrase répétée cinq fois fait un mur. */
                <p style={{ margin: '8px 0 0', fontSize: 13.5, color: th.textMute }}>
                  Sans votre réponse, la question n’apparaît pas sur votre page « Aide ».
                </p>
              )}

              {editingId === entry.id ? (
                <>
                  <label style={{ display: 'block', marginTop: 10 }}>
                    <span style={labelStyle(th)}>{`Votre réponse — ${entry.question}`}</span>
                    <textarea value={draft} onChange={(e) => setDraft(e.target.value)}
                      placeholder={entry.state === 'A_REMPLIR' ? 'Votre réponse, en quelques phrases.' : undefined}
                      style={{ ...areaStyle(th), minHeight: 100 }} />
                  </label>
                  {entry.state !== 'A_REMPLIR' && (
                    <p style={{ margin: '6px 0 0', fontSize: 12.5, color: th.textMute }}>
                      Une fois enregistrée, votre réponse ne suivra plus vos réglages (délais, horaires, coordonnées) :
                      c’est à vous de la tenir à jour. « Rendre la main à Palova » la remet à jour toute seule.
                    </p>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    <Btn onClick={() => saveEdit(entry)} disabled={busyId === entry.id} ariaLabel={`Enregistrer — ${entry.question}`}>
                      Enregistrer
                    </Btn>
                    <button onClick={() => setEditingId(null)} disabled={busyId === entry.id} style={iconBtn(th)}>Annuler</button>
                    {entry.state === 'CLUB' && (
                      <button onClick={() => clearOverride(entry)} disabled={busyId === entry.id} style={iconBtn(th)}
                        aria-label={`Rendre la main à Palova — ${entry.question}`}>
                        Rendre la main à Palova
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  <button onClick={() => toggleHidden(entry)} disabled={busyId === entry.id} style={iconBtn(th)}
                    aria-label={`${entry.state === 'MASQUEE' ? 'Réafficher' : 'Masquer'} — ${entry.question}`}>
                    {entry.state === 'MASQUEE' ? 'Réafficher' : 'Masquer'}
                  </button>
                  {/* « Réécrire » mentirait sur une question à compléter : Palova n'y a
                      jamais répondu, il n'y a rien à reprendre. */}
                  <button onClick={() => startEdit(entry)} disabled={busyId === entry.id} style={iconBtn(th)}
                    aria-label={`${entry.state === 'A_REMPLIR' ? 'Répondre' : 'Réécrire'} — ${entry.question}`}>
                    {entry.state === 'A_REMPLIR' ? 'Répondre' : 'Réécrire'}
                  </button>
                  {entry.state === 'CLUB' && (
                    <button onClick={() => clearOverride(entry)} disabled={busyId === entry.id} style={iconBtn(th)}
                      aria-label={`Rendre la main à Palova — ${entry.question}`}>
                      Rendre la main à Palova
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

// --- Éditeur FAQ ---

interface FaqDraft { id?: string; question: string; answerMarkdown: string; category: string; published: boolean }

function FaqEditor({ clubId, token, items, onChanged }: { clubId: string; token: string; items: AdminFaqItem[]; onChanged: () => void }) {
  const { th } = useTheme();
  const [rows, setRows] = useState<FaqDraft[]>(
    items.map((i) => ({ id: i.id, question: i.question, answerMarkdown: i.answerMarkdown, category: i.category ?? '', published: i.published })),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  const setRow = (idx: number, patch: Partial<FaqDraft>) => setRows((r) => r.map((row, i) => (i === idx ? { ...row, ...patch } : row)));

  const saveRow = async (idx: number) => {
    const row = rows[idx];
    if (!row.question.trim() || !row.answerMarkdown.trim()) { setError('Question et réponse sont requises.'); return; }
    setBusy(true); setError(null);
    try {
      const body = { question: row.question, answerMarkdown: row.answerMarkdown, category: row.category || null, published: row.published };
      if (row.id) await api.adminUpdateFaq(clubId, row.id, body, token);
      else await api.adminCreateFaq(clubId, body, token);
      onChanged();
    } catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  const doDeleteRow = async (idx: number) => {
    const row = rows[idx];
    if (!row?.id) return;
    setBusy(true);
    try { await api.adminDeleteFaq(clubId, row.id, token); onChanged(); }
    catch (e) { setError(humanError(e)); }
    finally { setBusy(false); }
  };

  const removeRow = (idx: number) => {
    const row = rows[idx];
    if (row.id) setConfirmDeleteIdx(idx);
    else setRows((r) => r.filter((_, i) => i !== idx));
  };

  const move = async (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[idx], next[j]] = [next[j], next[idx]];
    setRows(next);
    const orderedIds = next.filter((r) => r.id).map((r) => r.id!) as string[];
    if (orderedIds.length === next.length) {
      setBusy(true);
      try { await api.adminReorderFaq(clubId, orderedIds, token); } catch (e) { setError(humanError(e)); } finally { setBusy(false); }
    }
  };

  const addRow = () => setRows((r) => [...r, { question: '', answerMarkdown: '', category: '', published: true }]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...card(th), background: th.surface2 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: th.textMute }}>
          Un <strong>socle de questions communes</strong> (réserver, annuler, payer…) est déjà affiché d'office sur votre FAQ et tenu à jour par Palova.
          Ajoutez ici les questions propres à votre club (accès, parking, tarifs, tenue…).
        </p>
      </div>

      {error && <p style={{ color: th.danger, fontSize: 13, margin: 0 }}>{error}</p>}

      {rows.map((row, idx) => (
        <div key={row.id ?? `new-${idx}`} style={card(th)}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={row.question} placeholder="Question" onChange={(e) => setRow(idx, { question: e.target.value })} style={{ ...inputStyle(th), flex: 1 }} />
            <input value={row.category} placeholder="Rubrique (ex. Accès)" onChange={(e) => setRow(idx, { category: e.target.value })} style={{ ...inputStyle(th), width: 180 }} />
          </div>
          <textarea value={row.answerMarkdown} placeholder="Réponse (Markdown autorisé)" onChange={(e) => setRow(idx, { answerMarkdown: e.target.value })}
            style={{ ...areaStyle(th), minHeight: 110 }} />
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, color: th.text }}>
              <input type="checkbox" checked={row.published} onChange={(e) => setRow(idx, { published: e.target.checked })} />
              Publiée
            </label>
            <button onClick={() => move(idx, -1)} disabled={idx === 0 || busy} aria-label="Monter" style={iconBtn(th)}>↑</button>
            <button onClick={() => move(idx, 1)} disabled={idx === rows.length - 1 || busy} aria-label="Descendre" style={iconBtn(th)}>↓</button>
            <button onClick={() => removeRow(idx)} disabled={busy} style={{ ...iconBtn(th), color: ACCENTS.coral, marginLeft: 'auto' }}>Supprimer</button>
            <Btn onClick={() => saveRow(idx)} disabled={busy}>{row.id ? 'Enregistrer' : 'Ajouter'}</Btn>
          </div>
        </div>
      ))}

      <div><Btn variant="surface" icon="plus" onClick={addRow}>Nouvelle question</Btn></div>

      {confirmDeleteIdx !== null && (
        <ConfirmDialog
          title="Supprimer cette question ?"
          detail={rows[confirmDeleteIdx]?.question || undefined}
          message="Cette action est définitive."
          confirmLabel="Supprimer"
          busy={busy}
          onConfirm={() => { const idx = confirmDeleteIdx; setConfirmDeleteIdx(null); doDeleteRow(idx); }}
          onCancel={() => setConfirmDeleteIdx(null)}
        />
      )}
    </div>
  );
}

const iconBtn = (th: Theme): CSSProperties => ({
  border: `1px solid ${th.line}`, background: th.bg, color: th.text, cursor: 'pointer',
  borderRadius: 9, height: 36, padding: '0 12px', fontSize: 14, fontFamily: 'inherit',
});

'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';

import { useEffect, useMemo, useState } from 'react';
import { api, type PublicClubFaq, type SupportTicketCategory } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { CONTACT_EMAIL } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { PillTabs } from '@/components/ui/atoms';
import { useAdminRole } from '@/lib/admin/adminRole';
import { HelpCenter, filterForRole } from '@/components/help/HelpCenter';
import { HelpBrowser, type HelpBrowserEntry } from '@/components/help/HelpBrowser';
import { AttachmentPicker } from '@/components/support/AttachmentPicker';

const CLUB_CATEGORY = 'Le club';

/** L'ordre des rubriques suit l'ordre d'arrivée des entrées (le backend les émet déjà
 *  groupées par rubrique) — pas de liste dupliquée côté front. */
function categoriesInOrder(entries: { category: string }[]): string[] {
  const order: string[] = [];
  for (const e of entries) if (!order.includes(e.category)) order.push(e.category);
  return order;
}

type SupportTabKey = 'aide' | 'ecrire';
const SUPPORT_TABS: { value: SupportTabKey; label: string }[] = [
  { value: 'aide', label: 'Aide' },
  { value: 'ecrire', label: 'Nous écrire' },
];
/** Onglet initial depuis l'URL — `?tab=ecrire` doit rester une URL valide (liens d'email). */
function parseSupportTab(search: string): SupportTabKey {
  return new URLSearchParams(search).get('tab') === 'ecrire' ? 'ecrire' : 'aide';
}

const CATEGORIES: { key: SupportTicketCategory; label: string }[] = [
  { key: 'BUG', label: 'Bug' },
  { key: 'QUESTION', label: 'Question' },
  { key: 'SUGGESTION', label: 'Suggestion' },
  { key: 'BILLING', label: 'Facturation' },
];

const ERRORS: Record<string, string> = {
  RATE_LIMITED: 'Vous avez envoyé beaucoup de demandes — réessayez dans une heure.',
  VALIDATION_ERROR: 'Vérifiez le sujet (3 caractères min.) et la description (10 caractères min.).',
  SUPPORT_UNAVAILABLE: `Impossible d'envoyer votre demande. Réessayez, ou écrivez-nous à ${CONTACT_EMAIL}.`,
};

export default function AdminSupportPage() {
  const { token } = useAuth();
  const { club, slug } = useClub();
  const { th } = useTheme();
  const role = useAdminRole();
  const [tab, setTab] = useState<SupportTabKey>('aide');
  useEffect(() => { setTab(parseSupportTab(window.location.search)); }, []);

  // La doc réelle de vos joueurs — mêmes valeurs interpolées que /aide, pas une
  // rubrique générique : le comptoir répond avec le texte exact que lit l'adhérent.
  const [clubFaq, setClubFaq] = useState<PublicClubFaq | null>(null);
  const [clubFaqFailed, setClubFaqFailed] = useState(false);
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    api.getClubFaq(slug).then((f) => { if (!cancelled) setClubFaq(f); }).catch(() => { if (!cancelled) setClubFaqFailed(true); });
    return () => { cancelled = true; };
  }, [slug]);
  const clubFaqEntries: HelpBrowserEntry[] = useMemo(() => {
    if (!clubFaq) return [];
    return [
      ...clubFaq.socle,
      ...clubFaq.custom.map((c) => ({ id: c.id, category: c.category || CLUB_CATEGORY, question: c.question, answer: c.answer })),
    ];
  }, [clubFaq]);
  const clubFaqCategories = useMemo(() => categoriesInOrder(clubFaqEntries), [clubFaqEntries]);
  const changeTab = (k: SupportTabKey) => {
    setTab(k);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url.toString());
  };
  const [category, setCategory] = useState<SupportTicketCategory>('QUESTION');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ number: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!club || !token || busy) return;
    setSent(null);
    if (subject.trim().length < 3 || description.trim().length < 10) { setError(ERRORS.VALIDATION_ERROR); return; }
    setBusy(true); setError(null);
    try {
      const res = await api.adminCreateSupportTicket(club.id, { category, subject: subject.trim(), description: description.trim(), files }, token);
      setSent(res); setSubject(''); setDescription(''); setFiles([]);
    } catch (e) {
      setError(ERRORS[(e as Error).message] ?? ERRORS.SUPPORT_UNAVAILABLE);
    } finally { setBusy(false); }
  };

  const card: React.CSSProperties = { background: th.surface, border: `1px solid ${th.line}`, borderRadius: 14, padding: 18 };
  const input: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
    border: `1px solid ${th.line}`, background: th.bg, color: th.text, fontFamily: th.fontUI, fontSize: 14.5,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 760 }}>
      <AdminPageHeader><h1 style={{ fontFamily: th.fontUI, fontSize: 24, fontWeight: 800, color: th.text, margin: 0 }}>Support</h1></AdminPageHeader>

      {/* L'aide d'abord (déflection) : la moitié des questions ont déjà leur réponse.
          « Nous écrire » reste à un clic, et /admin/support?tab=ecrire y mène directement. */}
      <PillTabs options={SUPPORT_TABS} value={tab} onChange={changeTab} />

      {tab === 'aide' && (
        <>
          <HelpCenter viewerRole={role} initialRole={filterForRole(role)} />

          <section aria-label="L’aide de vos joueurs" style={{ display: 'flex', flexDirection: 'column', gap: 16, borderTop: `1px solid ${th.line}`, paddingTop: 20 }}>
            <div>
              <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: '0 0 4px' }}>L’aide de vos joueurs</h2>
              <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
                Exactement ce que voit un adhérent sur sa page « Aide » — répondez au comptoir avec ce texte-là.
              </p>
            </div>
            {clubFaqFailed ? (
              <p style={{ color: th.textFaint }}>La FAQ des joueurs est momentanément indisponible.</p>
            ) : !clubFaq ? (
              <p style={{ color: th.textFaint }}>Chargement…</p>
            ) : (
              <HelpBrowser entries={clubFaqEntries} categories={clubFaqCategories} />
            )}
          </section>
        </>
      )}

      {tab === 'ecrire' && (
      <section aria-label="Nous écrire" style={card}>
        <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: '0 0 4px' }}>Nous écrire</h2>
        <p style={{ margin: '0 0 14px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
          Un bug, une question, une idée ? L'équipe Palova vous répond par email.
        </p>

        {sent && (
          <div role="status" style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, background: `${th.accent}22`, color: th.text, fontFamily: th.fontUI, fontSize: 14, fontWeight: 600 }}>
            Demande{sent.number != null ? ` #${sent.number}` : ''} transmise — nous vous répondrons par email.
          </div>
        )}
        {error && (
          <div role="alert" style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, background: `${th.danger}1e`, color: th.danger, fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600 }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {CATEGORIES.map((c) => (
            <button key={c.key} onClick={() => setCategory(c.key)} aria-pressed={category === c.key}
              style={{
                padding: '7px 14px', borderRadius: 999, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700,
                border: `1.5px solid ${category === c.key ? th.accent : th.line}`,
                background: category === c.key ? `${th.accent}22` : 'transparent', color: th.text,
              }}>
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input aria-label="Sujet" placeholder="Sujet" maxLength={120} value={subject}
            onChange={(e) => { setSubject(e.target.value); setError(null); }} style={input} />
          <textarea aria-label="Description" placeholder="Décrivez votre demande (que faisiez-vous, sur quelle page, que s'est-il passé ?)"
            maxLength={5000} rows={6} value={description}
            onChange={(e) => { setDescription(e.target.value); setError(null); }} style={{ ...input, resize: 'vertical' }} />
        </div>

        <AttachmentPicker files={files} onChange={setFiles} disabled={busy} />

        <p style={{ margin: '10px 0 14px', fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
          Votre nom, votre email et le nom du club sont transmis avec votre demande pour que nous puissions vous répondre.
        </p>

        <button onClick={submit} disabled={busy}
          style={{
            padding: '10px 20px', borderRadius: 12, border: 'none', cursor: busy ? 'default' : 'pointer',
            background: th.accent, color: inkOn(th.accent), fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, opacity: busy ? 0.6 : 1,
          }}>
          {busy ? 'Envoi…' : 'Envoyer'}
        </button>
      </section>
      )}
    </div>
  );
}

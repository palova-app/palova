'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { ReactNode, useState, useEffect, useCallback } from 'react';
import { api, MessageReportRow } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, dangerBanner } from '@/lib/theme/theme';
import { Btn, PillTabs } from '@/components/ui/atoms';
import { Icon } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { colorForSeed } from '@/lib/theme/playerColors';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MatchesPanel } from '@/components/admin/moderation/MatchesPanel';

type ModTabKey = 'messages' | 'matchs';
const MESSAGES_TAB = { value: 'messages' as ModTabKey, label: 'Messages' };
// ⚠️ Onglet matchs gaté sur le système de niveau du club — c'est le garde-fou que portait
// l'entrée de menu /admin/matches avant son absorption (2026-08-04). Plus d'onglet « Litiges »
// depuis le 2026-09-22 : les joueurs règlent seuls un désaccord de score.
const MATCH_TABS: { value: ModTabKey; label: string }[] = [
  { value: 'matchs', label: 'Matchs confirmés' },
];
/** Onglet initial depuis l'URL — l'ex-route /admin/matches y redirige. */
function parseModTab(search: string, tabs: { value: ModTabKey }[]): ModTabKey {
  const raw = new URLSearchParams(search).get('tab');
  return tabs.some((t) => t.value === raw) ? (raw as ModTabKey) : 'messages';
}

const REASON_LABEL: Record<string, string> = { HARASSMENT: 'Harcèlement', ILLEGAL: 'Contenu illicite', SPAM: 'Spam', OTHER: 'Autre' };
// Les signalements « À traiter » restent tous affichés (file de travail active) ; seul
// l'historique (déjà résolu) est plafonné — même mécanique que « Passées »/Mon agenda.
const REPORT_PAGE_SIZE = 10;

function fmt(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// En-tête de section : point coloré + label + compteur (convention AgendaAdminList).
function SectionHead({ color, label, count }: { color: string; label: string; count: number }) {
  const { th } = useTheme();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 2px 10px' }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: color }} />
      <b style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: th.text }}>{label}</b>
      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textFaint }}>· {count}</span>
    </div>
  );
}

// Carte d'un signalement : liseré statut, tuile drapeau, message signalé en bloc
// citation, auteur avec pastille colorée, ligne signaleur, actions (ouvert seulement).
function ReportCard({ r, actions }: { r: MessageReportRow; actions?: ReactNode }) {
  const { th } = useTheme();
  const resolved = r.status === 'RESOLVED';
  const coralInk = th.danger;
  const stripe = resolved ? th.textFaint : ACCENTS.coral;
  const authorLine = [
    `${r.message.author.firstName} ${r.message.author.lastName}`,
    r.match?.resourceName,
    r.match ? fmt(r.match.startTime) : null,
    r.groupChat ? `Groupe de discussion — ${r.groupChat.objectName}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div style={{
      position: 'relative', overflow: 'hidden', background: th.surface, borderRadius: 16,
      boxShadow: th.shadow, padding: '15px 16px 15px 21px', opacity: resolved ? 0.72 : 1,
    }}>
      <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, background: stripe }} />
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 13 }}>
        <span aria-hidden style={{
          flex: 'none', width: 44, height: 44, marginTop: 2, borderRadius: 13,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: th.mode === 'floodlit' ? `${ACCENTS.coral}24` : `${ACCENTS.coral}40`,
        }}>
          <Icon name="flag" size={20} color={th.mode === 'floodlit' ? ACCENTS.coral : th.ink} />
        </span>

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{
              fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800, letterSpacing: 0.5,
              textTransform: 'uppercase', color: resolved ? th.textMute : coralInk,
            }}>{REASON_LABEL[r.reason]}</span>
            <span style={{ flex: 1 }} />
            {resolved && (
              <>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', borderRadius: 999, padding: '3px 9px',
                  fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap',
                  background: r.resolution === 'DELETED' ? `${th.accent}22` : `${th.textFaint}22`,
                  color: r.resolution === 'DELETED' ? th.accentInk : th.textFaint,
                }}>{r.resolution === 'DELETED' ? 'Supprimé' : 'Rejeté'}</span>
                {r.resolvedAt && (
                  <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, whiteSpace: 'nowrap' }}>{fmt(r.resolvedAt)}</span>
                )}
              </>
            )}
          </div>

          <div style={{
            background: th.surface2, borderRadius: 10, padding: '9px 12px',
            boxShadow: `inset 0 0 0 1px ${th.line}`, fontFamily: th.fontUI, fontSize: 14.5,
            color: th.text, lineHeight: 1.45, overflowWrap: 'anywhere',
          }}>
            {r.message.body || <i style={{ color: th.textFaint }}>Message supprimé</i>}
          </div>

          {/* ⚠️ Résoudre un signalement n'agit que sur LE MESSAGE : supprimer ou rejeter. Rien
              n'atteignait l'AUTEUR — face à un récidiviste, le seul geste réel (bloquer son
              adhésion) vivait sur sa fiche membre, sans aucun chemin depuis ici. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <Avatar firstName={r.message.author.firstName} lastName={r.message.author.lastName} avatarUrl={null} size={20} color={colorForSeed(r.message.author.id)} />
            <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, minWidth: 0 }}>{authorLine}</span>
            <a href={`/admin/members/${r.message.author.id}`}
              aria-label={`Voir la fiche de ${r.message.author.firstName} ${r.message.author.lastName}`}
              style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.accentInk, textDecoration: 'none', whiteSpace: 'nowrap' }}>
              Voir la fiche →
            </a>
          </div>

          <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
            Signalé par {r.reporter.firstName} {r.reporter.lastName} le {fmt(r.createdAt)}
            {r.detail ? <> — <i>« {r.detail} »</i></> : null}
          </div>

          {actions && <div style={{ display: 'flex', gap: 10, marginTop: 5, flexWrap: 'wrap' }}>{actions}</div>}
        </div>
      </div>
    </div>
  );
}

export default function AdminModerationPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const levelEnabled = useLevelSystemEnabled();
  const clubId = club?.id;

  const [items, setItems] = useState<MessageReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<MessageReportRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [resolvedVisible, setResolvedVisible] = useState(REPORT_PAGE_SIZE);
  const [tab, setTab] = useState<ModTabKey>('messages');
  // Via le hook, comme partout ailleurs : une seule façon de poser la question. Ici le layout
  // admin ne rend rien tant que le club n'est pas chargé, donc aucun clignotement possible —
  // mais lire le drapeau en direct ferait diverger cette page le jour où cette garde bouge.
  const baseTabs = !levelEnabled ? [MESSAGES_TAB] : [MESSAGES_TAB, ...MATCH_TABS];

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true); setLoadError(null);
    try { setItems((await api.adminListReports(clubId, token)).items); }
    catch (err) {
      setLoadError((err as Error).message === 'FORBIDDEN'
        ? 'Cette page est réservée aux administrateurs du club.'
        : 'Impossible de charger les signalements. Réessayez.');
    }
    finally { setLoading(false); }
  }, [token, clubId]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  // Onglet initial depuis l'URL (?tab=), puis reflété — pour que /admin/matches redirige ici.
  useEffect(() => { setTab(parseModTab(window.location.search, baseTabs)); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const changeTab = (k: ModTabKey) => {
    setTab(k);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url.toString());
  };

  const resolve = async (report: MessageReportRow, action: 'DELETE' | 'REJECT') => {
    if (!token || !clubId) return;
    setBusy(report.id); setActionError(null);
    try {
      const updated = await api.adminResolveReport(clubId, report.id, action, token);
      setItems((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch {
      setActionError('Échec de l\'action, réessayez.');
    } finally { setBusy(null); setConfirmDelete(null); }
  };

  const open = items.filter((r) => r.status === 'OPEN');
  const resolved = items.filter((r) => r.status === 'RESOLVED');

  // Le compte ne s'affiche QUE s'il y a du travail : un « · 0 » permanent sur chaque pastille
  // ferait du bruit sans rien dire. « Matchs confirmés » n'en porte jamais — c'est un journal,
  // rien n'y est en attente.
  const countFor = (k: ModTabKey) => (k === 'messages' ? open.length : 0);
  const modTabs = baseTabs.map((t) => {
    const n = countFor(t.value);
    return n > 0 ? { ...t, label: `${t.label} · ${n}` } : t;
  });

  const header = (
    <>
      <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay, fontSize: 26, color: th.text, marginBottom: 4 }}>Signalements</h1></AdminPageHeader>
      <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, marginBottom: 16 }}>
        Ce que le staff doit traiter : messages signalés par les membres, et annulation d’un match confirmé.
      </div>
      {/* Onglets : « Matchs » avait sa propre entrée de menu (/admin/matches) jusqu'au 2026-08-04,
          alors que c'est la même file d'arbitrage. Ses 2 segments sont remontés ici à plat plutôt
          qu'imbriqués — deux rangées de pastilles auraient été illisibles. */}
      <div style={{ marginBottom: 20 }}>
        <PillTabs options={modTabs} value={tab} onChange={changeTab} />
      </div>
    </>
  );

  if (tab === 'matchs') return <div style={{ maxWidth: 760 }}>{header}<MatchesPanel /></div>;

  return (
    <div style={{ maxWidth: 760 }}>
      {header}

      {actionError && <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{actionError}</div>}

      {loading ? (
        <div style={{ fontFamily: th.fontUI, color: th.textMute }}>Chargement…</div>
      ) : loadError ? (
        <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{loadError}</div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '46px 20px' }}>
          <span aria-hidden style={{
            width: 44, height: 44, borderRadius: 13, margin: '0 auto 12px',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: th.mode === 'floodlit' ? `${ACCENTS.emerald}24` : `${ACCENTS.emerald}40`,
          }}>
            <Icon name="check" size={20} color={th.mode === 'floodlit' ? ACCENTS.emerald : th.ink} />
          </span>
          <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 800, color: th.text }}>Aucun signalement</div>
          <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, marginTop: 4 }}>
            Les messages signalés par les membres apparaîtront ici.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {open.length > 0 && (
            <section>
              <SectionHead color={ACCENTS.coral} label="À traiter" count={open.length} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {open.map((r) => (
                  <ReportCard key={r.id} r={r} actions={
                    <>
                      <Btn variant="danger" onClick={() => setConfirmDelete(r)} disabled={busy === r.id}>Supprimer le message</Btn>
                      <Btn variant="surface" onClick={() => resolve(r, 'REJECT')} disabled={busy === r.id}>Rejeter</Btn>
                    </>
                  } />
                ))}
              </div>
            </section>
          )}

          {open.length === 0 && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, fontFamily: th.fontUI,
              fontSize: 13, fontWeight: 600, color: th.successInk,
            }}>
              <Icon name="check" size={15} color={th.successInk} />
              Aucun signalement en attente.
            </div>
          )}

          {resolved.length > 0 && (
            <section>
              <SectionHead color={th.textFaint} label="Historique" count={resolved.length} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {resolved.slice(0, resolvedVisible).map((r) => <ReportCard key={r.id} r={r} />)}
              </div>
              {resolved.length > resolvedVisible && (
                <button type="button" onClick={() => setResolvedVisible((v) => v + REPORT_PAGE_SIZE)} style={{
                  marginTop: 10, width: '100%', padding: '10px 0', borderRadius: 10,
                  border: `1px solid ${th.line}`, background: th.surface, color: th.text, cursor: 'pointer',
                  fontFamily: th.fontUI, fontWeight: 600,
                }}>Charger plus</button>
              )}
            </section>
          )}
        </div>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Supprimer le message"
          message="Le message sera retiré du chat et le signalement clos."
          confirmLabel="Supprimer" cancelLabel="Annuler"
          busy={busy === confirmDelete.id}
          onConfirm={() => resolve(confirmDelete, 'DELETE')}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

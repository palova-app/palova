'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useState, useEffect, useCallback, CSSProperties } from 'react';
import { api, ClubBroadcastItem } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Btn, Segmented, Chip, PillTabs } from '@/components/ui/atoms';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { RichEmailEditor } from '@/components/admin/email/RichEmailEditor';
import { EmailPreview } from '@/components/admin/email/EmailPreview';
import { RecipientPicker } from '@/components/admin/broadcast/RecipientPicker';
import { EmailTemplatesPanel } from '@/components/admin/broadcast/EmailTemplatesPanel';
import {
  broadcastHasContent, hasAnyChannel, BroadcastChannels, EMAIL_BROADCAST_ENABLED,
  readPendingRecipients, BroadcastRecipient, BroadcastAudience, BroadcastDraft,
  broadcastDraftKey, readBroadcastDraft, broadcastDeliveryLabel,
} from '@/lib/admin/broadcast';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { humanError } from '@/lib/errors';

type CommTabKey = 'diffusion' | 'emails';
const COMM_TABS: { value: CommTabKey; label: string }[] = [
  { value: 'diffusion', label: 'Diffusion' },
  { value: 'emails', label: 'Emails automatiques' },
];
/** Onglet initial depuis l'URL — l'ex-route /admin/emails y redirige. */
function parseCommTab(search: string): CommTabKey {
  return new URLSearchParams(search).get('tab') === 'emails' ? 'emails' : 'diffusion';
}

type BroadcastKind = 'INFO' | 'COMMERCIAL';

// `body` porte le HTML riche émis par l'éditeur (format stocké, sans variables).
const EMPTY_FORM = { title: '', body: '', url: '' };

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export default function AdminBroadcastPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;

  const [tab, setTab] = useState<CommTabKey>('diffusion');
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [items, setItems] = useState<ClubBroadcastItem[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [previewResult, setPreviewResult] = useState<{ key: string; html?: string; error?: string }>();
  const [sampleUserId, setSampleUserId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const [savedDraft, setSavedDraft] = useState<BroadcastDraft | null>(null);
  const [draftMessage, setDraftMessage] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historyQuery, setHistoryQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [channels, setChannels] = useState<BroadcastChannels>({ email: EMAIL_BROADCAST_ENABLED, inApp: true, push: true });
  const [recipients, setRecipients] = useState<BroadcastRecipient[] | null>(null);
  const [kind, setKind] = useState<BroadcastKind>('INFO');
  const [audResult, setAudResult] = useState<{ key: string; data?: BroadcastAudience; error?: string }>();
  const [audAttempt, setAudAttempt] = useState(0);
  const audKey = JSON.stringify([clubId, recipients, kind, channels, audAttempt]);
  const aud = audResult?.key === audKey ? audResult.data : undefined;
  const audError = audResult?.key === audKey ? audResult.error : undefined;
  const sampleId = recipients?.some((r) => r.userId === sampleUserId) ? sampleUserId : undefined;
  const previewKey = JSON.stringify([clubId, form, sampleId]);
  const preview = previewResult?.key === previewKey ? previewResult : undefined;

  useEffect(() => {
    if (!token || !clubId) return;
    let live = true;
    api.getMyProfile(token).then((me) => {
      if (!live) return;
      const key = broadcastDraftKey(clubId, me.id);
      setDraftKey(key); setSavedDraft(readBroadcastDraft(key));
    }).catch(() => { if (live) setDraftMessage('Sauvegarde indisponible pour cette session.'); });
    return () => { live = false; };
  }, [token, clubId]);

  function saveDraft() {
    if (!draftKey) return;
    const draft = { ...form, kind, recipients };
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); setSavedDraft(draft); setDraftMessage('Brouillon sauvegardé sur ce navigateur. Aucun envoi programmé.'); }
    catch { setDraftMessage('Le navigateur ne permet pas de sauvegarder ce brouillon.'); }
  }

  function restoreDraft() {
    if (!savedDraft) return;
    setForm({ title: savedDraft.title, body: savedDraft.body, url: savedDraft.url });
    setKind(savedDraft.kind); setRecipients(savedDraft.recipients);
    setDraftMessage('Brouillon repris. Vérifiez les destinataires avant toute notification.');
  }

  // Sélection déposée depuis la page Membres (Task 6) : one-shot, ne re-cible jamais au refresh.
  useEffect(() => {
    const pending = readPendingRecipients();
    if (pending && pending.length) setRecipients(pending);
  }, []);

  const labelStyle: CSSProperties = {
    fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
    color: th.textMute, display: 'flex', flexDirection: 'column', gap: 6,
  };
  const inputStyle: CSSProperties = {
    height: 46, padding: '0 14px', borderRadius: 12,
    background: th.bg, color: th.text, border: `1px solid ${th.line}`,
    fontFamily: th.fontUI, fontSize: 15,
  };
  const linkBtnStyle: CSSProperties = {
    border: 'none', background: 'transparent', color: th.accentInk,
    fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, cursor: 'pointer', padding: 0,
  };

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    try {
      setError(null);
      const data = await api.getClubBroadcasts(clubId, token);
      setRecipientCount(data.recipientCount);
      setItems(data.items);
    } catch (e) {
      setError(humanError(e));
    } finally {
      setLoading(false);
    }
  }, [token, clubId]);

  useEffect(() => {
    if (ready && token && clubId) load();
  }, [ready, token, clubId, load]);

  // Onglet initial depuis l'URL (?tab=), puis reflété — pour que /admin/emails redirige ici.
  useEffect(() => { setTab(parseCommTab(window.location.search)); }, []);
  const changeTab = (k: CommTabKey) => {
    setTab(k);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url.toString());
  };

  // Les réponses anciennes ne remplacent jamais l'audience ou le rendu courant.
  useEffect(() => {
    if (!token || !clubId) return;
    let live = true;
    const h = setTimeout(async () => {
      try {
        const result = await api.previewClubBroadcast(clubId, {
          title: form.title.trim(), bodyHtml: form.body, url: form.url.trim() || undefined, sampleUserId: sampleId,
        }, token);
        if (live) setPreviewResult({ key: previewKey, ...result });
      } catch (e) { if (live) setPreviewResult({ key: previewKey, error: humanError(e) }); }
    }, 400);
    return () => { live = false; clearTimeout(h); };
  }, [token, clubId, form.title, form.body, form.url, sampleId, previewKey]);

  useEffect(() => {
    if (!token || !clubId) return;
    let live = true;
    const h = setTimeout(async () => {
      try {
        const data = await api.broadcastAudience(clubId, {
          recipientUserIds: recipients ? recipients.map((r) => r.userId) : undefined, kind, channels,
        }, token);
        if (live) setAudResult({ key: audKey, data });
      } catch (e) { if (live) setAudResult({ key: audKey, error: humanError(e) }); }
    }, 400);
    return () => { live = false; clearTimeout(h); };
  }, [token, clubId, recipients, kind, channels, audKey]);

  const uploadImage = useCallback(async (file: File) => {
    if (!token || !clubId) throw new Error('Non connecté');
    return (await api.adminUploadEmailImage(clubId, file, token)).url;
  }, [token, clubId]);

  const canSend = form.title.trim().length > 0 && broadcastHasContent(form.body) && hasAnyChannel(channels)
    && form.title.trim().length <= 200 && !!aud && aud.total > 0 && (aud.inApp > 0 || aud.push > 0)
    && (recipients === null || recipients.length > 0);

  const confirmMessage = aud
    ? aud.total + ' membres ciblés · ' + aud.inApp + ' notifications dans l’application · ' + aud.push + ' destinataires push potentiels. Aucun email ne sera envoyé.'
    : 'L’audience doit être vérifiée avant de notifier les membres.';

  async function handleConfirm() {
    if (!token || !clubId || !canSend) return;
    setSending(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const payload: {
        title: string; bodyHtml: string; url?: string; channels: BroadcastChannels;
        recipientUserIds?: string[]; kind: BroadcastKind;
      } = {
        title: form.title.trim(),
        bodyHtml: form.body,
        channels,
        recipientUserIds: recipients ? recipients.map((r) => r.userId) : undefined,
        kind,
      };
      if (form.url.trim()) payload.url = form.url.trim();
      const verified = await api.broadcastAudience(clubId, { recipientUserIds: payload.recipientUserIds, kind, channels }, token);
      if (JSON.stringify(verified) !== JSON.stringify(aud)) {
        setAudResult({ key: audKey, data: verified });
        setError('L’audience a changé. Vérifiez les nouveaux chiffres puis confirmez à nouveau.');
        setConfirm(false); return;
      }
      const result = await api.sendClubBroadcast(clubId, payload, token);
      setSuccessMsg(result.delivery ? broadcastDeliveryLabel(result.delivery) + ' · ' + result.delivery.inAppCreated + ' notifications créées. Aucun email envoyé.' : 'Message traité. Consultez l’historique.');
      setForm(EMPTY_FORM);
      setRecipients(null);
      setKind('INFO');
      if (draftKey) { try { localStorage.removeItem(draftKey); setSavedDraft(null); } catch { /* sans incidence sur le résultat */ } }
      setConfirm(false);
      await load();
    } catch (e) {
      setError(humanError(e));
      setConfirm(false);
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ maxWidth: 1120 }}>
      <AdminPageHeader><h1 style={{
        fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34,
        letterSpacing: -0.5, margin: '0 0 6px', color: th.text,
      }}>
        Communication
      </h1></AdminPageHeader>

      {/* Onglets : ce que le club envoie — une diffusion ponctuelle, ou le contenu des 18 emails
          automatiques. « Emails » avait sa propre entrée de menu jusqu'au 2026-08-04. */}
      <div style={{ margin: '14px 0 4px' }}>
        <PillTabs options={COMM_TABS} value={tab} onChange={changeTab} />
      </div>

      {tab === 'emails' ? <EmailTemplatesPanel /> : (
      <>
      {recipientCount !== null && (
        <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '0 0 24px' }}>
          Votre club compte{' '}
          <strong style={{ color: th.text }}>{recipientCount} membre{recipientCount > 1 ? 's' : ''} actif{recipientCount > 1 ? 's' : ''}</strong>
        </p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))', gap: 24, alignItems: 'start', marginBottom: 36 }}>
        {/* Compose form */}
        <section style={{
          background: th.bgElev, borderRadius: 18, padding: 'clamp(14px, 3vw, 24px)',
          border: `1px solid ${th.line}`, minWidth: 0,
        }}>
          <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: '0 0 20px' }}>
            Composer un message
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontWeight: 600 }}>Destinataires</span>
                <button type="button" style={linkBtnStyle} aria-expanded={pickerOpen} onClick={() => setPickerOpen((v) => !v)}>
                  {pickerOpen ? 'Fermer la sélection' : 'Choisir les destinataires'}
                </button>
              </div>
              {pickerOpen && clubId && token && <RecipientPicker clubId={clubId} token={token} value={recipients} onChange={setRecipients} />}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                {recipients === null ? (
                  <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
                    Tous les membres actifs{recipientCount !== null ? ` (${recipientCount})` : ''}
                  </span>
                ) : recipients.length === 0 ? (
                  <>
                    <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.danger }}>
                      Aucun destinataire sélectionné.
                    </span>
                    <button type="button" onClick={() => setRecipients(null)} style={linkBtnStyle}>
                      Revenir à tous les membres
                    </button>
                  </>
                ) : (
                  <>
                    <span style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.text }}>
                      {recipients.length} destinataire{recipients.length > 1 ? 's' : ''}
                    </span>
                    {recipients.slice(0, 8).map((r) => (
                      <span key={r.userId} style={{
                        display: 'inline-flex', alignItems: 'center', gap: 5, background: th.surface2,
                        borderRadius: 999, padding: '3px 6px 3px 10px', fontFamily: th.fontUI, fontSize: 12.5, color: th.text,
                      }}>
                        {r.name}
                        <button
                          type="button"
                          aria-label={`Retirer ${r.name}`}
                          onClick={() => setRecipients((recipients ?? []).filter((x) => x.userId !== r.userId))}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 12, lineHeight: 1, padding: 2 }}
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                    {recipients.length > 8 && <span>et {recipients.length - 8} autres</span>}
                    <button type="button" onClick={() => setRecipients(null)} style={linkBtnStyle}>
                      Tout le club
                    </button>
                  </>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute }}>
                Type de message
              </span>
              <Segmented
                value={kind}
                onChange={setKind}
                options={[{ value: 'INFO', label: 'Info club' }, { value: 'COMMERCIAL', label: 'Commercial' }]}
              />
              <div aria-live="polite" style={{ background: th.surface2, borderRadius: 12, padding: 12, fontSize: 13, lineHeight: 1.6 }}>
                {aud ? <>
                  <strong>{aud.total} membres ciblés</strong>
                  <div>{aud.email} éligibles à l’email · {aud.emailConsentMissing} sans accord email · {aud.emailUnavailable} sans adresse utilisable</div>
                  <div>{aud.inApp} notifications dans l’appli · {aud.push} destinataires push potentiels</div>
                  {aud.excluded > 0 && <div>{aud.excluded} ne recevront rien sur les canaux sélectionnés.</div>}
                  {aud.ignored > 0 && <div>{aud.ignored} membres sélectionnés écartés : absents ou inactifs dans ce club.</div>}
                  <div style={{ marginTop: 6 }}>Les emails sont désactivés. L’éligibilité indique une audience possible après activation.</div>
                </> : audError ? <><span role="alert">Audience indisponible. {audError}</span>{' '}
                  <button type="button" style={linkBtnStyle} onClick={() => setAudAttempt((n) => n + 1)}>Recalculer</button></> : 'Vérification des destinataires…'}
              </div>
            </div>

            <label style={labelStyle}>
              Titre
              <input
                style={inputStyle}
                placeholder="Titre du message"
                maxLength={200}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </label>

            {/* Div (pas <label>) : le label engloberait les boutons de l'éditeur. */}
            <div style={labelStyle}>
              Message
              <div style={{ fontWeight: 400 }}>
                <RichEmailEditor
                  value={form.body}
                  vars={[
                    { key: 'prenom', label: 'Prénom', sample: 'Camille' },
                    { key: 'nom', label: 'Nom', sample: 'Durand' },
                  ]}
                  onChange={(stored) => setForm((f) => ({ ...f, body: stored }))}
                  onUploadImage={uploadImage}
                />
              </div>
            </div>

            <label style={labelStyle}>
              Lien (optionnel)
              <input
                style={inputStyle}
                placeholder="https://…"
                type="url"
                value={form.url}
                onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
              />
            </label>

            {/* Canaux d'envoi : le club choisit ; push couplé à la cloche. */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, marginBottom: 6 }}>
                Comment l&apos;envoyer
              </span>
              <div>
                <SwitchRow
                  disabled={!EMAIL_BROADCAST_ENABLED}
                  checked={channels.email}
                  onChange={(v) => { if (EMAIL_BROADCAST_ENABLED) setChannels((c) => ({ ...c, email: v })); }}
                  title="Email"
                  description="Envoi désactivé. Vous pouvez préparer et prévisualiser votre email."
                />
              </div>
              <SwitchRow
                checked={channels.inApp}
                onChange={(v) => setChannels((c) => ({ ...c, inApp: v, push: v ? c.push : false }))}
                title="Notification dans l'appli"
                description="Dans la cloche des membres."
              />
              <div>
                <SwitchRow
                  disabled={!channels.inApp}
                  checked={channels.push}
                  onChange={(v) => setChannels((c) => ({ ...c, push: v }))}
                  title="Notification push"
                  description="Alerte sur le téléphone (si activée par le membre)."
                />
              </div>
              <div>
                <SwitchRow disabled checked={false} onChange={() => {}} title="SMS" description="Bientôt disponible." />
              </div>
              {!hasAnyChannel(channels) && (
                <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.danger, margin: '4px 0 0' }}>
                  Choisissez au moins un canal.
                </p>
              )}
            </div>

            {error && (
              <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.danger, margin: 0 }}>{error}</p>
            )}
            {successMsg && (
              <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.accentInk, margin: 0, fontWeight: 600 }}>
                {successMsg}
              </p>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', marginTop: 4 }}>
              <Btn variant="surface" disabled={!draftKey || sending} onClick={saveDraft}>Sauvegarder le brouillon</Btn>
              {savedDraft && <Btn variant="ghost" disabled={sending} onClick={restoreDraft}>Reprendre le brouillon</Btn>}
              <Btn
                variant="primary"
                disabled={!canSend || sending}
                onClick={() => setConfirm(true)}
              >
                Notifier les membres
              </Btn>
            </div>
            {draftMessage && <p role="status" style={{ fontSize: 12, color: th.textMute }}>{draftMessage}</p>}
          </div>
        </section>

        {/* Aperçu (collant en desktop) */}
        <div style={{ position: 'sticky', top: 12, minWidth: 0 }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, marginBottom: 6 }}>
            Aperçu de l&apos;email
          </div>
          <p style={{ color: th.textMute, fontSize: 13, lineHeight: 1.5 }}>Préparation uniquement · aucun email envoyé.</p>
          <label style={{ ...labelStyle, marginBottom: 12 }}>Personnalisation de l’aperçu
            <select value={sampleId ?? ''} onChange={(e) => setSampleUserId(e.target.value)} style={{ ...inputStyle, width: '100%' }}>
              <option value="">Camille Durand · exemple fictif</option>
              {(recipients ?? []).map((r) => <option key={r.userId} value={r.userId}>{r.name}</option>)}
            </select>
          </label>
          {!preview ? <p role="status">Actualisation de l’aperçu…</p>
            : preview.error ? <p role="alert">{preview.error}</p> : <EmailPreview html={preview.html ?? ''} />}
          <section aria-label="Capacité email" style={{ marginTop: 16, padding: 16, borderRadius: 14, background: th.bgElev, border: '1px solid ' + th.line, fontSize: 13, lineHeight: 1.6 }}>
            <strong>Capacité email</strong>
            <p style={{ margin: '6px 0' }}>0 email disponible · envoi désactivé</p>
            <div>Plafond quotidien par club : {aud?.emailCapacity?.dailyLimit ?? 'non configuré'}</div>
            <div>Plafond mensuel par club : {aud?.emailCapacity?.monthlyLimit ?? 'non configuré'}</div>
            <p style={{ margin: '8px 0 0', color: th.textMute }}>Les quotas fournisseur sont partagés entre clubs et emails automatiques. Leur solde n’est pas encore connecté.</p>
          </section>
        </div>
      </div>

      {/* History */}
      <section>
        <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: '0 0 14px' }}>
          Historique
        </h2>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <input aria-label="Rechercher dans l’historique" placeholder="Rechercher un message" value={historyQuery} onChange={(e) => setHistoryQuery(e.target.value)} style={{ ...inputStyle, flex: 1, minWidth: 0 }} />
          <select aria-label="Filtrer l’historique" value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)} style={inputStyle}>
            <option value="all">Tous les messages</option><option value="INFO">Info club</option><option value="COMMERCIAL">Commercial</option><option value="issues">À vérifier</option>
          </select>
          <Btn variant="ghost" disabled={loading} onClick={load}>Actualiser</Btn>
        </div>
        {loading && (
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textFaint }}>Chargement…</p>
        )}

        {!loading && items.length === 0 && (
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>Aucun message envoyé pour l&apos;instant.</p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.filter((item) => item.title.toLocaleLowerCase('fr').includes(historyQuery.toLocaleLowerCase('fr'))
            && (historyFilter === 'all' || historyFilter === item.kind || historyFilter === 'issues' && item.delivery && item.delivery.state !== 'COMPLETED')).map((item) => (
            <div
              key={item.id}
              style={{
                background: th.bgElev, borderRadius: 14, padding: '16px 20px',
                border: `1px solid ${th.line}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 6 }}>
                <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text }}>
                  {item.title}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <Chip tone={item.kind === 'COMMERCIAL' ? 'accent' : 'mute'}>
                    {item.kind === 'COMMERCIAL' ? 'Commercial' : 'Info'}
                  </Chip>
                  <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
                    {formatDate(item.createdAt)}
                  </span>
                </div>
              </div>
              <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '0 0 8px', lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {item.body}
              </p>
              <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint }}>
                {item.recipientCount} destinataire{item.recipientCount > 1 ? 's' : ''} ciblé{item.recipientCount > 1 ? 's' : ''}
              </span>
              <p style={{ margin: '8px 0 0', color: item.delivery?.failed ? th.danger : th.textMute, fontSize: 13 }}>{broadcastDeliveryLabel(item.delivery)}</p>
              {item.delivery && <details style={{ marginTop: 8, fontSize: 13, lineHeight: 1.6 }}>
                <summary style={{ cursor: 'pointer' }}>Détails du traitement</summary>
                <div>{item.delivery.inAppCreated} notifications créées · {item.delivery.pushAttempted} tentatives push · {item.delivery.emailAttempted} tentatives email</div>
                <div>{item.delivery.skipped} sans canal disponible · {item.delivery.failed} échecs</div>
                <p style={{ color: th.textMute, margin: '6px 0' }}>Une tentative push ne garantit ni livraison ni lecture. Un traitement interrompu ne doit pas être renvoyé en entier.</p>
              </details>}
            </div>
          ))}
        </div>
      </section>

      {confirm && (
        <ConfirmDialog
          title="Notifier les membres ?"
          message={confirmMessage}
          confirmLabel="Confirmer les notifications"
          cancelLabel="Retour"
          busy={sending}
          onConfirm={handleConfirm}
          onCancel={() => setConfirm(false)}
        />
      )}
      </>
      )}
    </div>
  );
}

'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  api, ProspectMails, ProspectRow, ProspectsPayload, ProspectSendOutcome, ProspectSendReport,
} from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { isGenericInbox } from '@/lib/chat/genericInbox';
import { FOLLOW_UP_AFTER_DAYS, followUpDue, followUpDueAt } from '@/lib/platform/prospectFollowUp';
import { Chip, PillTabs } from '@/components/ui/atoms';
import { EmailPreview } from '@/components/admin/email/EmailPreview';
import { ActionMenu, ActionMenuItem, kebabStyle } from '@/components/ui/ActionMenu';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DialogShell } from '@/components/ui/DialogShell';
import PrepareDemoDialog from '@/components/superadmin/PrepareDemoDialog';
import ProspectCardDialog from '@/components/superadmin/ProspectCardDialog';

const STATUS_LABEL: Record<ProspectRow['status'], string> = {
  TO_SEND: 'À envoyer',
  SENT: 'Envoyé',
  REPLIED: 'A répondu',
  UNSUBSCRIBED: 'Désinscrit',
  BOUNCED: 'Rejeté',
  // ⚠️ Plus « adresse personnelle » : depuis le 2026-09-05 une boîte grand public entre en
  // file comme les autres. Il ne reste ici que ce qu'on a écarté à la main (« Ne plus
  // contacter ») et l'adresse illisible, qu'aucun libellé commun ne peut nommer plus précisément.
  EXCLUDED: 'Écartée — aucun envoi',
  // Venu de lui-même par la page vitrine : jamais démarché, c'est à Emil de le rappeler.
  INBOUND: 'Venu des réseaux',
};

function statusColor(th: ReturnType<typeof useTheme>['th'], status: ProspectRow['status']): string {
  if (status === 'REPLIED' || status === 'INBOUND') return th.accent;
  if (status === 'BOUNCED' || status === 'EXCLUDED') return th.danger;
  if (status === 'UNSUBSCRIBED') return th.textFaint;
  return th.textMute;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}

/** Le jour seul — pour une échéance à venir, l'heure exacte n'apprend rien. */
function formatDate(at: number | null): string {
  if (at === null) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date(at));
}

type SortKey = 'name' | 'status' | 'demo' | 'sentAt' | 'visits' | 'lastVisit';
// Premier clic sur une colonne : le sens qui répond à la question qu'on se pose
// (« qui a le plus visité », « prospecté le plus récemment »), pas systématiquement croissant.
const SORT_FIRST_DIR: Record<SortKey, 'asc' | 'desc'> = {
  name: 'asc', status: 'asc', demo: 'desc', sentAt: 'desc', visits: 'desc', lastVisit: 'desc',
};

function time(iso: string | null): number {
  return iso ? new Date(iso).getTime() : -Infinity;
}

/**
 * ⚠️ Recherche SANS accents ni casse : les noms de clubs en portent presque tous
 * (« Ferrière », « Ménimur », « Érables ») et personne ne tape les accents dans un champ de
 * recherche. Même règle que le dédoublonnage de l'import.
 */
function normalizeSearch(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * L'entonnoir. Chaque étape est un filtre — on lit le chiffre, on clique, on voit qui.
 *
 * ⚠️ « A regardé » lit `realVisit`, jamais `humanVisitCount > 0` : le battement de présence
 * n'écarte plus les scanners (cf. `backend/src/services/prospect/realVisit.ts`). Le compteur
 * doit dire 0 tant qu'aucun club n'a réellement ouvert la démonstration — c'est précisément
 * l'information qu'on a crue fausse pendant trois jours.
 */
type Focus = 'all' | 'sent' | 'followedUp' | 'seen' | 'replied' | 'generic' | 'callback' | 'inbound';

/** Un rappel est dû dès que sa date est passée — un rappel dépassé doit réclamer, pas s'effacer. */
function callbackDue(p: ProspectRow, now: number): boolean {
  return !!p.callbackAt && new Date(p.callbackAt).getTime() <= now;
}

/** « 1 relancés » se lit comme une faute et fait douter du reste des chiffres. */
function plural(n: number, word: string): string {
  return n > 1 ? `${word}s` : word;
}

function matchesFocus(p: ProspectRow, focus: Focus, now: number): boolean {
  switch (focus) {
    case 'sent': return !!p.sentAt;
    case 'followedUp': return !!p.followUpAt;
    case 'seen': return p.realVisit;
    case 'replied': return p.status === 'REPLIED';
    case 'generic': return isGenericInbox(p.email);
    case 'callback': return callbackDue(p, now);
    case 'inbound': return p.status === 'INBOUND';
    default: return true;
  }
}

/**
 * Le compte rendu d'un lot, en une phrase. ⚠️ Il nomme ce qui est PARTI (irréversible) et
 * pourquoi on s'est arrêté — « rien ne s'est passé » et « le quota est atteint » ne se
 * distinguent pas autrement, et les deux ressemblent à une panne.
 */
function sendReportLabel(r: ProspectSendReport): string {
  const parts: string[] = [];
  if (r.sent) parts.push(`${r.sent} premier${r.sent > 1 ? 's' : ''} envoi${r.sent > 1 ? 's' : ''}`);
  if (r.followedUp) parts.push(`${r.followedUp} relance${r.followedUp > 1 ? 's' : ''}`);
  const partis = parts.length ? `Parti : ${parts.join(' et ')}.` : 'Aucun mail n’est parti.';
  const raison: Record<ProspectSendReport['stoppedBy'], string> = {
    COUNT: '',
    DONE: ' Plus personne à écrire pour l’instant.',
    QUOTA_REACHED: ' Le quota du jour est atteint.',
    BOUNCED: ` ${r.bounced} rejet — le lot s’est arrêté là.`,
    SUSPENDED: ' La campagne est suspendue.',
    NOT_CONFIGURED: ' Aucun compte d’envoi dédié n’est configuré.',
    NOT_RUNNING: ' La campagne n’est pas initialisée.',
  };
  return `${partis}${raison[r.stoppedBy]}`;
}

/**
 * Le compte rendu d'un envoi CIBLÉ (une ligne, pas un lot) — même vocabulaire que
 * `sendReportLabel`, réduit à un prospect nommé.
 */
const SEND_TO_OUTCOME_LABEL: Record<ProspectSendOutcome, (name: string) => string> = {
  SENT: (name) => `${name} : premier email envoyé.`,
  FOLLOWED_UP: (name) => `${name} : relance envoyée.`,
  // ⚠️ Dire « rien n'est parti » en toutes lettres : c'est LA question qu'on se pose devant ce
  // message, et un doute ici se paie par une lettre envoyée deux fois « pour être sûr ».
  ALREADY_SENT: (name) => `${name} : déjà écrit à l’instant par un autre envoi — rien n’est reparti.`,
  BOUNCED: (name) => `${name} : l’adresse a rejeté l’envoi — écarté du reste de la campagne.`,
  EXCLUDED: (name) => `${name} : adresse impossible (domaine de test) — club écarté, rien n’est parti.`,
  QUOTA_REACHED: () => 'Le quota du jour est atteint.',
  SUSPENDED: () => 'Campagne suspendue — aucun envoi possible.',
  NOT_CONFIGURED: () => 'Aucun compte d’envoi dédié n’est configuré.',
  NOT_RUNNING: () => 'La campagne n’est pas initialisée.',
};

function compareBy(key: SortKey, a: ProspectRow, b: ProspectRow): number {
  switch (key) {
    case 'name': return a.name.localeCompare(b.name, 'fr');
    case 'status': return STATUS_LABEL[a.status].localeCompare(STATUS_LABEL[b.status], 'fr');
    case 'demo': return Number(!!a.demoSlug) - Number(!!b.demoSlug);
    case 'sentAt': return time(a.sentAt) - time(b.sentAt);
    // ⚠️ Trie sur les vues HUMAINES d'abord : c'est la question qu'on pose au tableau
    // (« qui a regardé ? »), les clics ne départagent que les ex æquo.
    case 'visits': return (a.humanVisitCount - b.humanVisitCount) || (a.visitCount - b.visitCount);
    case 'lastVisit': return time(a.lastVisitAt) - time(b.lastVisitAt);
  }
}

/**
 * Le lien à envoyer. Deux liens, même code — le cookie posé au premier clic ouvre l'autre aussi.
 *
 * ⚠️ Quand une démonstration a été préparée à l'enseigne de ce club, le lien pointe DESSUS :
 * c'est tout l'intérêt de l'avoir préparée. Sinon, la démo générique, comme avant.
 */
function demoLink(code: string, demoSlug: string | null): string {
  const root = (process.env.NEXT_PUBLIC_ROOT_DOMAINS || process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'localhost')
    .split(',')[0]!.trim();
  return `https://${demoSlug || 'demo'}.${root}/?c=${code}`;
}

export default function ProspectionPage() {
  const { th } = useTheme();
  const { token } = useAuth();
  const [data, setData] = useState<ProspectsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuFor, setMenuFor] = useState<ProspectRow | null>(null);
  const [importText, setImportText] = useState('');
  const [importSource, setImportSource] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);
  const [prepareFor, setPrepareFor] = useState<ProspectRow | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<ProspectRow | null>(null);
  const [convertFor, setConvertFor] = useState<ProspectRow | null>(null);
  const [convertEmail, setConvertEmail] = useState('');
  const [convertError, setConvertError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState<{ slug: string; label: string } | null>(null);
  const [sendCount, setSendCount] = useState(1);
  const [confirmSend, setConfirmSend] = useState(false);
  const [sendReport, setSendReport] = useState<ProspectSendReport | null>(null);
  // Le geste ciblé : envoyer À CE prospect précis, en dehors de l'ordre de la file — l'ordre
  // de la file reste le comportement du bouton « Envoyer » du bandeau.
  const [confirmSendTo, setConfirmSendTo] = useState<{ prospect: ProspectRow; kind: 'FIRST' | 'FOLLOW_UP' } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Tri par défaut : les visites les plus récentes en tête — c'est la question qu'on se pose
  // en arrivant sur l'écran (« qui a regardé depuis la dernière fois ? »). Un prospect jamais
  // visité (lastVisitAt null) tombe en bas, pas en tête.
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'lastVisit', dir: 'desc' });
  // Replié par défaut : un geste occasionnel, pas la première chose à voir en arrivant — moins
  // à faire défiler pour atteindre le tableau, qui est la vraie surface de travail.
  const [importOpen, setImportOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState<Focus>('all');
  const [cardFor, setCardFor] = useState<ProspectRow | null>(null);
  /** Instant du dernier chargement — la seule référence de « ce rappel est-il dû ? ». */
  const [now, setNow] = useState(0);
  // La lecture des lettres : le prospect ouvert, ses deux lettres composées, l'onglet courant.
  const [mailsFor, setMailsFor] = useState<ProspectRow | null>(null);
  const [mails, setMails] = useState<ProspectMails | null>(null);
  const [mailsKind, setMailsKind] = useState<'FIRST' | 'FOLLOW_UP'>('FIRST');
  const [mailsError, setMailsError] = useState<string | null>(null);

  function toggleSort(key: SortKey) {
    setSort((s) => (s && s.key === key
      ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: SORT_FIRST_DIR[key] }));
  }

  const load = useCallback(() => {
    if (!token) return;
    api.platformProspects(token)
      // ⚠️ L'instant est FIGÉ au chargement, jamais relu pendant le rendu : « ce rappel est-il
      // dû ? » est lu à trois endroits (le compteur, le filtre, la pastille de la ligne) et
      // trois `Date.now()` d'un même rendu peuvent tomber de part et d'autre de minuit.
      .then((d) => { setNow(Date.now()); setData(d); })
      .catch(() => setError('Impossible de charger la prospection. Réessayez.'));
  }, [token]);

  useEffect(load, [load]);

  /**
   * Arme ou désarme la CADENCE automatique (un envoi toutes les 25 min, 9h → 18h), et lève au
   * passage la suspension pour rejets en série — c'est le même `start` côté serveur.
   *
   * ⚠️ Ne touche PAS au bouton « Envoyer » : un envoi demandé explicitement passe outre la
   * pause. Mettre en pause veut dire « plus rien ne part tout seul », jamais « je ne peux
   * plus rien envoyer ».
   */
  async function setCampaignRunning(next: boolean) {
    if (!token || !data) return;
    setBusy(true); setError(null);
    try {
      await api.platformSetCampaign(next ? 'start' : 'pause', token);
      load();
    } catch {
      setError('Échec de la mise à jour de la campagne. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  /**
   * L'envoi, à la main. ⚠️ Le SEUL déclencheur du produit depuis le 2026-09-01 : ces lettres
   * partent sous le nom d'Emil, à de vrais clubs, et ne se rattrapent pas.
   */
  async function sendBatch() {
    if (!token) return;
    setBusy(true); setError(null); setConfirmSend(false);
    try {
      setSendReport(await api.platformSendProspects(sendCount, token));
      load();
    } catch {
      setError('L’envoi a échoué. Réessayez.');
    } finally {
      setBusy(false);
    }
  }

  /**
   * L'envoi ciblé : CE prospect, CE mail (le premier ou la relance), tout de suite — le
   * complément chirurgical de `sendBatch`, qui suit toujours la file. ⚠️ Le succès va au
   * bandeau discret (`notice`), un refus (quota, suspension, adresse rejetée…) au bandeau
   * d'erreur — même partage que le reste de l'écran.
   */
  async function sendTo(p: ProspectRow, kind: 'FIRST' | 'FOLLOW_UP') {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      const { outcome } = await api.platformSendProspectTo(p.id, kind, token);
      const label = SEND_TO_OUTCOME_LABEL[outcome](p.name);
      if (outcome === 'SENT' || outcome === 'FOLLOWED_UP') setNotice(label); else setError(label);
      load();
    } catch (e) {
      // ⚠️ « Pas encore » se dit autrement que « raté » : le serveur refuse une relance avant
      // le délai, et l'écran doit nommer la raison plutôt que d'inviter à réessayer.
      setError((e as Error)?.message === 'FOLLOW_UP_TOO_EARLY'
        ? `Trop tôt pour relancer ${p.name} : une relance attend au moins ${FOLLOW_UP_AFTER_DAYS} jours après la première lettre.`
        : (e as Error)?.message === 'FOLLOW_UP_PAUSED'
          ? 'Relances coupées : aucune relance ne part tant que la lettre de relance n’a pas été revue.'
          : 'Échec de l’envoi. Réessayez.');
    } finally {
      setBusy(false);
      setConfirmSendTo(null);
    }
  }

  /**
   * Ouvre la lecture des deux lettres de ce club.
   *
   * ⚠️ L'onglet ouvert par défaut est la DERNIÈRE lettre réellement partie : la question qu'on
   * se pose en ouvrant est « qu'a-t-il reçu ? », pas « que dit le gabarit ». Rien d'envoyé ⇒ le
   * 1er mail, qui est justement ce qui partira.
   */
  async function openMails(p: ProspectRow) {
    if (!token) return;
    setMailsFor(p); setMails(null); setMailsError(null);
    setMailsKind(p.followUpAt ? 'FOLLOW_UP' : 'FIRST');
    try {
      setMails(await api.platformProspectMails(p.id, token));
    } catch {
      setMailsError('Impossible de composer les lettres de ce club. Réessayez.');
    }
  }

  async function doImport() {
    if (!token) return;
    // ⚠️ Les deux dernières colonnes sont FACULTATIVES : un fichier à trois colonnes
    // (Club;Email;Ville) s'importe exactement comme avant.
    const rows = importText.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const [name, email, city, contactName, contactPhone] = line.split(';').map((s) => s.trim());
      return {
        name: name || '', email: email || '', city: city || undefined,
        contactName: contactName || undefined, contactPhone: contactPhone || undefined,
      };
    }).filter((r) => r.name && r.email);
    if (!rows.length) return;
    setBusy(true); setError(null);
    try {
      const res = await api.platformImportProspects(rows, importSource || 'import', token);
      setImportResult(`${res.created} créés · ${res.excluded} écartés (adresses illisibles) · ${res.duplicates} doublons`);
      setImportText('');
      load();
    } catch {
      setError("Échec de l'import. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(p: ProspectRow, status: 'TO_SEND' | 'REPLIED' | 'EXCLUDED') {
    if (!token) return;
    try {
      await api.platformUpdateProspect(p.id, { status }, token);
      load();
    } catch {
      setError('Échec de la mise à jour. Réessayez.');
    }
  }

  // La lettre « ouverture prochaine » : seulement sur un club pas encore écrit (le serveur le
  // garde aussi), et elle n'a son bouton gérant qu'avec une démo dédiée.
  async function setLetter(p: ProspectRow, letter: 'OPENING' | 'LONG') {
    if (!token) return;
    try {
      await api.platformUpdateProspect(p.id, { letter }, token);
      load();
    } catch {
      setError('Impossible de changer la lettre : elle ne se change qu’avant le premier envoi.');
    }
  }

  async function copyLink(p: ProspectRow) {
    try { await navigator.clipboard.writeText(demoLink(p.code, p.demoSlug)); } catch { /* presse-papiers indisponible */ }
  }

  async function removeDemo(p: ProspectRow) {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await api.platformRemoveDemo(p.id, token);
      load();
    } catch {
      setError('Échec de la suppression de la démo. Réessayez.');
    } finally {
      setBusy(false);
      setConfirmRemove(null);
    }
  }

  async function convertDemo(p: ProspectRow, ownerEmail: string) {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      const res = await api.platformConvertDemo(p.id, ownerEmail, token);
      setNotice(`${p.name} est désormais un vrai club : ${res.slug}.palova.fr`);
      load();
      setConvertFor(null);
    } catch {
      // ⚠️ Le dialogue reste ouvert : l'adresse saisie est peut-être simplement fausse, et la
      // refermer obligerait à tout recommencer sans savoir ce qui a échoué.
      setConvertError('Conversion impossible. Vérifiez que cette adresse a bien un compte Palova.');
    } finally {
      setBusy(false);
    }
  }

  async function resetDemo(slug: string) {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await api.platformResetDemo(slug, token);
      setNotice(`Démonstration ${slug} remise à neuf.`);
      setConfirmReset(null);
    } catch {
      setError('La remise à neuf a échoué.');
    } finally {
      setBusy(false);
    }
  }

  const cell: React.CSSProperties = {
    padding: '9px 14px', borderBottom: `1px solid ${th.line}`, fontSize: 13, color: th.text, verticalAlign: 'middle',
  };
  // Sticky : la liste s'allonge à chaque import, garder les en-têtes visibles en descendant
  // évite de remonter tout en haut pour se rappeler quelle colonne on regarde.
  const head: React.CSSProperties = {
    ...cell, color: th.textMute, fontWeight: 700, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: 0.4,
    padding: '9px 14px', background: th.bgElev, position: 'sticky', top: 0, zIndex: 1,
  };
  const actionBtn: React.CSSProperties = {
    border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
    borderRadius: 9, padding: '6px 12px', cursor: 'pointer', fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap',
  };
  // Le geste ciblé, en lien plutôt qu'en bouton bordé : posé sur chaque ligne éligible, un
  // bouton plein répété N fois ferait plus de bruit que la colonne qui le porte.
  const inlineSendBtn: React.CSSProperties = {
    border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer',
    fontSize: 11, fontWeight: 700, padding: 0, textAlign: 'left', textDecoration: 'underline',
  };

  // ⚠️ `running` arme le CRON, jamais le bouton « Envoyer » : un envoi demandé explicitement
  // passe outre la pause (le serveur le sait, `{ manual: true }`). Ne pas l'ajouter à
  // `sendDisabled` — ce serait refuser à Emil un geste qu'il vient de demander.
  const campaignRunning = !!data?.campaign?.running;

  // Ce qui refuse un envoi MANUEL. Partagé par le bouton du bandeau ET les boutons ciblés
  // d'une ligne : les mêmes raisons de refuser valent pour les deux.
  const sendDisabled = busy || (data ? !data.ready : false) || !!data?.campaign?.suspendedAt;

  // ⚠️ Mémoïsé : `data?.items ?? []` fabrique un tableau NEUF à chaque rendu, ce qui invalide
  // le tri ET les compteurs de l'entonnoir à chaque frappe dans la recherche.
  const items = useMemo(() => data?.items ?? [], [data]);
  const sortedItems = useMemo(() => {
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...items].sort((a, b) => sign * compareBy(sort.key, a, b));
  }, [items, sort]);

  // La recherche porte sur les TROIS champs affichés dans la colonne Club (nom, adresse,
  // ville) : on cherche aussi bien « Modèle » qu'un domaine (« fft.fr », pour voir d'un coup
  // tous les clubs écrits via la fédération) qu'un nom de club.
  const shownItems = useMemo(() => {
    const q = normalizeSearch(query.trim());
    return sortedItems.filter((p) =>
      matchesFocus(p, focus, now)
      && (!q || normalizeSearch(`${p.name} ${p.email} ${p.city ?? ''}`).includes(q)));
  }, [sortedItems, query, focus, now]);

  /**
   * ⚠️ Les compteurs se calculent sur `items`, JAMAIS sur `shownItems` : sinon les chiffres
   * bougent sous le curseur au moment précis où on clique dessus.
   */
  const counts = useMemo(() => {
    return {
      all: items.length,
      sent: items.filter((p) => p.sentAt).length,
      followedUp: items.filter((p) => p.followUpAt).length,
      seen: items.filter((p) => p.realVisit).length,
      replied: items.filter((p) => p.status === 'REPLIED').length,
      generic: items.filter((p) => isGenericInbox(p.email)).length,
      callback: items.filter((p) => callbackDue(p, now)).length,
      inbound: items.filter((p) => p.status === 'INBOUND').length,
    } as Record<Focus, number>;
  }, [items, now]);

  const filtered = query.trim() !== '' || focus !== 'all';
  function clearFilters() { setQuery(''); setFocus('all'); }

  // Une étape d'entonnoir : un nombre, son libellé, et le filtre qui va avec. Retaper l'étape
  // active la relâche — sinon il faut aller chercher « Effacer » à l'autre bout de la carte.
  function funnelStep(key: Focus, n: number, label: string, tone?: string) {
    // ⚠️ « importés » n'est jamais rendu ACTIF : c'est l'absence de filtre, pas un filtre. Cerclé
    // comme les autres, il se lisait comme une sélection en cours qu'on cherche à défaire.
    const active = focus === key && key !== 'all';
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={() => setFocus(active ? 'all' : key)}
        style={{
          display: 'inline-flex', alignItems: 'baseline', gap: 5, padding: '3px 8px',
          borderRadius: 8, cursor: 'pointer', font: 'inherit',
          border: `1px solid ${active ? th.accent : 'transparent'}`,
          background: active ? th.surface : 'transparent',
          color: th.textMute,
        }}
      >
        <strong style={{ fontFamily: th.fontMono, fontSize: 14, color: tone ?? th.text }}>{n}</strong>
        <span>{label}</span>
      </button>
    );
  }

  const funnelSep = () => <span aria-hidden style={{ color: th.textFaint }}>·</span>;

  // En-tête cliquable : le <th> porte aria-sort (lu par les lecteurs d'écran), le bouton
  // porte le geste. La flèche est décorative — l'état est déjà dans aria-sort.
  function sortHead(key: SortKey, label: string, align: 'left' | 'right') {
    const active = sort.key === key;
    return (
      <th
        style={{ ...head, textAlign: align, padding: 0 }}
        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button type="button" onClick={() => toggleSort(key)} style={{
          width: '100%', border: 'none', background: 'transparent', cursor: 'pointer',
          font: 'inherit', color: active ? th.text : th.textMute, letterSpacing: 'inherit',
          textTransform: 'inherit', padding: '9px 14px',
          display: 'flex', alignItems: 'center', gap: 5,
          justifyContent: align === 'right' ? 'flex-end' : 'flex-start',
        }}>
          {label}
          <span aria-hidden style={{ opacity: active ? 1 : 0.3, fontSize: 10 }}>
            {active && sort.dir === 'asc' ? '▲' : '▼'}
          </span>
        </button>
      </th>
    );
  }

  const menuItems = (p: ProspectRow): ActionMenuItem[] => [
    // En tête, et sur TOUTES les lignes : sur un club jamais écrit, ça montre ce qui partira.
    { label: 'Voir les mails', icon: 'mail', onClick: () => openMails(p) },
    { label: 'Ouvrir le carnet', icon: 'phone', onClick: () => setCardFor(p) },
    { label: 'A répondu', icon: 'check', onClick: () => updateStatus(p, 'REPLIED') },
    { label: 'Ne plus contacter', icon: 'x', tone: 'danger', onClick: () => updateStatus(p, 'EXCLUDED') },
    { label: 'Remettre à envoyer', icon: 'repeat', onClick: () => updateStatus(p, 'TO_SEND') },
    ...(p.status === 'TO_SEND' ? [p.letterVariant === 'OPENING'
      ? { label: 'Lettre habituelle', icon: 'mail' as const, onClick: () => setLetter(p, 'LONG') }
      : { label: 'Lettre « ouverture prochaine »', icon: 'mail' as const, onClick: () => setLetter(p, 'OPENING') }] : []),
    // Les gestes de démonstration n'apparaissent que quand il y en a une : proposer
    // « convertir » sur un prospect sans démo n'aurait aucun sens.
    ...(p.demoSlug ? [
      { label: 'Remettre à neuf', icon: 'repeat' as const,
        onClick: () => setConfirmReset({ slug: p.demoSlug!, label: p.name }) },
      { label: 'Il signe — convertir en vrai club', icon: 'check' as const,
        onClick: () => { setConvertEmail(''); setConvertError(null); setConvertFor(p); } },
      { label: 'Supprimer la démo', icon: 'trash' as const, tone: 'danger' as const,
        onClick: () => setConfirmRemove(p) },
    ] : []),
  ];

  return (
    <div>
      <h1 style={{ fontFamily: th.fontDisplay, fontSize: 26, fontWeight: 700, color: th.text, margin: '0 0 12px' }}>
        Prospection
      </h1>

      {error && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}
      {notice && (
        <div style={{
          marginBottom: 16, padding: '11px 14px', borderRadius: 11, fontSize: 14,
          background: th.surface, border: `1px solid ${th.accent}`, color: th.text,
        }}>
          {notice}
        </div>
      )}

      <div style={{
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, padding: '12px 16px', marginBottom: 14,
      }}>
        {/* ⚠️ L'état de la CADENCE se lit avant tout le reste (renversement du 2026-09-05) :
            tant qu'elle tourne, des lettres partent sous le nom d'Emil pendant qu'il regarde
            ailleurs — un écran qui ne le dirait pas serait pire que pas d'écran du tout.
            Le compteur du jour est commun aux deux chemins : une relance pèse autant qu'un
            premier envoi pour le fournisseur de messagerie. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            aria-hidden
            style={{
              width: 9, height: 9, borderRadius: '50%',
              background: campaignRunning ? th.success : th.textFaint,
            }}
          />
          <div style={{ fontSize: 14, color: th.textMute }}>
            <strong style={{ color: th.text }}>{campaignRunning ? 'Campagne en cours' : 'Campagne en pause'}</strong>
            {' · '}
            <strong style={{ color: th.text }}>{data?.sentToday ?? 0}</strong> envoyés aujourd’hui sur {data?.campaign?.dailyQuota ?? 40}
          </div>
          {/* ⚠️ Le bouton dit ce qu'il VA faire, pas l'état courant — la pastille et le
              libellé portent déjà l'état, et « Démarrer » sur une campagne en cours se lit
              comme un bouton mort. */}
          <button
            type="button"
            onClick={() => setCampaignRunning(!campaignRunning)}
            disabled={busy || !data || !data.ready || !!data.campaign?.suspendedAt}
            style={actionBtn}
          >
            {campaignRunning ? 'Mettre en pause' : 'Démarrer'}
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
          <label htmlFor="send-count" style={{ fontSize: 13, color: th.textFaint }}>Combien de mails</label>
          <select
            id="send-count"
            value={sendCount}
            onChange={(e) => setSendCount(Number(e.target.value))}
            style={{
              ...actionBtn, padding: '7px 10px', background: th.bg, color: th.text, cursor: 'pointer',
            }}
          >
            {[1, 5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button
            type="button"
            onClick={() => { setSendReport(null); setConfirmSend(true); }}
            disabled={sendDisabled}
            style={{
              ...actionBtn,
              background: th.accent, color: th.onAccent, borderColor: th.accent,
              opacity: sendDisabled ? 0.5 : 1,
            }}
          >
            Envoyer
          </button>
        </div>

        {/* ⚠️ Garde-fou de réputation commun aux deux chemins (cadence ET bouton) : la
            suspension automatique se voit, et ne se lève qu'explicitement. */}
        {data?.campaign?.suspendedAt && (
          <div style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            fontSize: 13, ...dangerBanner(th), borderRadius: 10, padding: '9px 12px',
          }}>
            <span>Campagne suspendue{data.campaign.suspendedReason ? ` — ${data.campaign.suspendedReason}` : ''}. Plus rien ne part, ni tout seul ni à la main. « Réactiver » relance aussi la cadence.</span>
            <button type="button" onClick={() => setCampaignRunning(true)} disabled={busy} style={{ ...actionBtn, marginLeft: 'auto' }}>
              Réactiver
            </button>
          </div>
        )}

        {sendReport && (
          <div style={{ width: '100%', fontSize: 13, color: th.textMute }}>
            {sendReportLabel(sendReport)}
          </div>
        )}
        {/* Le club vitrine `demo` n'appartient à aucun prospect : sans cette porte, le club le
            plus visité de tous serait le seul qu'on ne peut pas rafraîchir à la main. */}
        <button
          type="button"
          aria-label="Remettre à neuf la démo générique"
          onClick={() => setConfirmReset({ slug: 'demo', label: 'la démo générique' })}
          style={actionBtn}
        >
          Remettre à neuf la démo générique
        </button>
        {data && !data.ready && (
          <div style={{ width: '100%', fontSize: 12.5, color: th.warning }}>
            Aucun compte d’envoi dédié configuré (CAMPAIGN_SMTP_HOST) — aucun envoi n’est possible.
          </div>
        )}
      </div>

      <div style={{
        background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, marginBottom: 14, overflow: 'hidden',
      }}>
        <button
          type="button"
          onClick={() => setImportOpen((o) => !o)}
          aria-expanded={importOpen}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '11px 16px',
            border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left',
            fontFamily: th.fontUI, fontWeight: 700, fontSize: 14, color: th.text,
          }}
        >
          <span style={{ flex: 1 }}>Importer des clubs</span>
          {/* Le compte rendu du dernier import reste lisible même le panneau refermé — sinon
              refermer après avoir importé fait disparaître la confirmation. */}
          {importResult && !importOpen && (
            <span style={{ fontSize: 12.5, fontWeight: 400, color: th.textMute }}>{importResult}</span>
          )}
          <span aria-hidden style={{ fontSize: 10, color: th.textFaint, transform: importOpen ? 'rotate(180deg)' : 'none' }}>▼</span>
        </button>
        {importOpen && (
          <div style={{ padding: '0 16px 16px' }}>
            <div style={{ fontSize: 12.5, color: th.textFaint, marginBottom: 10 }}>
              Une ligne par club : nom ; email ; ville ; contact ; téléphone
              <span style={{ opacity: 0.75 }}> — les deux dernières colonnes sont facultatives.</span>
            </div>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={4}
              placeholder={'Padel Altitude;contact@padel-altitude.fr;Toulouse;Marc Dubois;05 61 00 00 00'}
              style={{
                width: '100%', padding: '10px 12px', borderRadius: 10, border: `1px solid ${th.line}`,
                background: th.surface, color: th.text, fontFamily: th.fontMono, fontSize: 13, resize: 'vertical',
              }}
            />
            <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
              <input
                value={importSource}
                onChange={(e) => setImportSource(e.target.value)}
                placeholder="Source (ex. liste-53)"
                style={{
                  flex: '0 1 220px', padding: '9px 12px', borderRadius: 9, border: `1px solid ${th.line}`,
                  background: th.surface, color: th.text, fontSize: 13,
                }}
              />
              <button type="button" onClick={doImport} disabled={busy || !importText.trim()} style={actionBtn}>
                Importer
              </button>
              {importResult && <span style={{ fontSize: 13, color: th.textMute }}>{importResult}</span>}
            </div>
          </div>
        )}
      </div>

      <div style={{ background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, overflow: 'hidden' }}>
        {/* L'entonnoir : lire un chiffre, cliquer, voir qui. C'est la seule surface du produit
            qui répond à « où ça bloque ? » — au 04/09/2026 : 49 écrits, 0 réponse.
            ⚠️ « ont vraiment regardé » lit `realVisit`, pas le compteur de battements. */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', padding: '10px 14px',
          borderBottom: `1px solid ${th.line}`, fontSize: 13,
        }}>
          {funnelStep('all', counts.all, plural(counts.all, 'importé'))}
          {funnelSep()}
          {funnelStep('sent', counts.sent, plural(counts.sent, 'écrit'))}
          {funnelSep()}
          {funnelStep('followedUp', counts.followedUp, plural(counts.followedUp, 'relancé'))}
          {funnelSep()}
          {funnelStep('seen', counts.seen, counts.seen > 1 ? 'ont vraiment regardé' : 'a vraiment regardé',
            counts.seen > 0 ? th.accent : undefined)}
          {funnelSep()}
          {funnelStep('replied', counts.replied, plural(counts.replied, 'réponse'),
            counts.replied > 0 ? th.accent : undefined)}

          {/* Les deux diagnostics ne sont pas des étapes de l'entonnoir : ils disent POURQUOI il
              se resserre, et ce qu'il reste à faire. D'où le renvoi à droite. */}
          <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {counts.inbound > 0 && funnelStep('inbound', counts.inbound,
              counts.inbound > 1 ? 'venus des réseaux' : 'venu des réseaux', th.accent)}
            {counts.generic > 0 && funnelStep('generic', counts.generic, 'en boîte partagée')}
            {counts.callback > 0 && (
              <>
                {counts.generic > 0 && funnelSep()}
                {funnelStep('callback', counts.callback, 'à rappeler', th.danger)}
              </>
            )}
          </span>
        </div>

        {/* La recherche appartient au TABLEAU, pas au bandeau d'envoi : elle est posée sur sa
            carte, au-dessus des en-têtes qu'elle filtre. Une seule rangée, très plate — la
            page est déjà trop haute. */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px',
          borderBottom: `1px solid ${th.line}`,
        }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Rechercher un club"
            placeholder="Rechercher un club, une adresse, une ville…"
            style={{
              flex: '1 1 240px', minWidth: 0, padding: '7px 11px', borderRadius: 9,
              border: `1px solid ${th.line}`, background: th.surface, color: th.text, fontSize: 13,
            }}
          />
          {/* ⚠️ « Effacer » remet la recherche ET l'étape de l'entonnoir : sinon on efface trois
              lettres, la liste reste courte, et rien à l'écran ne dit pourquoi. */}
          {filtered && (
            // « Effacer » nu, comme dans les autres barres de filtres du produit.
            <button
              type="button"
              onClick={clearFilters}
              style={{
                border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer',
                fontSize: 12.5, fontWeight: 600, padding: '4px 2px', whiteSpace: 'nowrap',
              }}
            >
              Effacer
            </button>
          )}
          <span style={{ fontSize: 12.5, color: th.textFaint, whiteSpace: 'nowrap' }}>
            {filtered ? `${shownItems.length} sur ${items.length}` : `${items.length} club${items.length > 1 ? 's' : ''}`}
          </span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              {sortHead('name', 'Club', 'left')}
              {sortHead('status', 'Statut', 'left')}
              {sortHead('demo', 'Démo', 'left')}
              {sortHead('sentAt', 'Mails envoyés', 'left')}
              {sortHead('visits', 'Vues', 'right')}
              {sortHead('lastVisit', 'Dernière visite', 'left')}
              <th style={{ ...head, textAlign: 'right' }}>Actions</th>
            </tr></thead>
            <tbody>
              {shownItems.map((p) => (
                <tr key={p.id}>
                  <td style={cell}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                      <span style={{ fontWeight: 700 }}>{p.name}</span>
                      {p.letterVariant === 'OPENING' && (
                        <span style={{ alignSelf: 'flex-start' }}><Chip color={th.accentInk}>Ouverture</Chip></span>
                      )}
                      <span style={{ color: th.textFaint, fontSize: 12 }}>
                        {p.email}{p.city ? ` · ${p.city}` : ''}
                        {/* ⚠️ Discret, jamais une couleur d'alerte : écrire à `contact@` est du
                            B2B parfaitement légal. C'est un diagnostic — « personne ne possède
                            cette boîte » —, pas un reproche. */}
                        {isGenericInbox(p.email) && (
                          <span style={{ fontStyle: 'italic' }}> · boîte partagée</span>
                        )}
                      </span>
                      {/* Le carnet ne sert à rien s'il ne remonte jamais : un rappel dû réclame
                          ici, là où le regard descend déjà la liste. */}
                      {p.callbackAt && (
                        <span style={{
                          fontSize: 11.5, fontWeight: 700,
                          color: callbackDue(p, now) ? th.danger : th.textMute,
                        }}>
                          À rappeler · {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' })
                            .format(new Date(p.callbackAt))}
                          {p.contactName ? ` · ${p.contactName}` : ''}
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={cell}><Chip color={statusColor(th, p.status)}>{STATUS_LABEL[p.status]}</Chip></td>
                  <td style={cell}>
                    {p.demoSlug ? (
                      <span style={{ fontFamily: th.fontMono, fontSize: 12.5, color: th.textMute }}>{p.demoSlug}</span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Préparer la démo — ${p.name}`}
                        onClick={() => setPrepareFor(p)}
                        style={actionBtn}
                      >
                        Préparer sa démo
                      </button>
                    )}
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap', color: th.textMute, fontSize: 12.5 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                      {/* ⚠️ Les deux lettres sont NOMMÉES : en dates nues, la colonne ne répondait
                          pas à la question qu'on lui pose (« qu'a reçu ce club ? ») — il fallait
                          savoir qu'une date seule voulait dire « premier envoi ». */}
                      {p.sentAt ? (
                        <span><span style={{ color: th.textFaint }}>1er mail · </span>{formatDateTime(p.sentAt)}</span>
                      ) : <span>—</span>}
                      {/* La relance est unique : la date affichée dit du même coup qu'il n'y en
                          aura pas d'autre — après, c'est le téléphone. */}
                      {p.followUpAt && (
                        <span><span style={{ color: th.textFaint }}>Relance · </span>{formatDateTime(p.followUpAt)}</span>
                      )}
                      {/* Le geste ciblé : CE prospect, tout de suite, hors de l'ordre de la
                          file — l'éligibilité (TO_SEND / SENT sans relance) est revérifiée côté
                          serveur, ce bouton n'en est qu'un raccourci. */}
                      {p.status === 'TO_SEND' && (
                        <button
                          type="button"
                          disabled={sendDisabled}
                          onClick={() => setConfirmSendTo({ prospect: p, kind: 'FIRST' })}
                          style={{ ...inlineSendBtn, opacity: sendDisabled ? 0.5 : 1 }}
                        >
                          Envoyer le 1er email
                        </button>
                      )}
                      {/* ⚠️ Une relance attend au moins FOLLOW_UP_AFTER_DAYS, ici comme dans la
                          file automatique : le geste ciblé choisit la CIBLE, jamais le délai.
                          Avant l'échéance on ne montre pas un bouton grisé mais la DATE — un
                          bouton mort n'apprend rien, et c'est le serveur qui tranche de toute
                          façon (`FOLLOW_UP_TOO_EARLY`). */}
                      {p.status === 'SENT' && !p.followUpAt && (
                        followUpDue(p.sentAt, now) ? (
                          <button
                            type="button"
                            disabled={sendDisabled}
                            onClick={() => setConfirmSendTo({ prospect: p, kind: 'FOLLOW_UP' })}
                            style={{ ...inlineSendBtn, opacity: sendDisabled ? 0.5 : 1 }}
                          >
                            Envoyer la relance
                          </button>
                        ) : (
                          <span style={{ color: th.textFaint }}>
                            Relance possible le {formatDate(followUpDueAt(p.sentAt))}
                          </span>
                        )
                      )}
                    </div>
                  </td>
                  {/* ⚠️ Le chiffre n'est mis en avant que si le SERVEUR juge la visite réelle
                      (`realVisit`) : les battements de présence ne suffisent plus, les bacs à
                      sable de détonation d'URL exécutent du JavaScript — trois « vues humaines »
                      du 01/09/2026 sont arrivées 65 à 87 s après l'envoi, 1re et dernière à la
                      même seconde. En gras et en encre pleine, elles faisaient croire que trois
                      clubs regardaient la démonstration. ⚠️ « Personne n'a regardé » se dit avec
                      UN tiret, comme la colonne voisine — deux zéros empilés remplissent la
                      cellule de bruit pour n'annoncer rien. Les deux compteurs tiennent sur UNE
                      ligne : cette colonne ne doit pas être la plus haute de la rangée alors
                      qu'elle porte le moins de texte. */}
                  <td style={{ ...cell, textAlign: 'right' }}>
                    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: 6, whiteSpace: 'nowrap' }}>
                      <span
                        title={p.humanVisitCount > 0 && !p.realVisit
                          ? 'Battements arrivés juste après l’envoi, en un seul coup — signature d’un antivirus de messagerie, pas d’un visiteur.'
                          : undefined}
                        style={{
                          fontFamily: th.fontMono,
                          fontWeight: p.realVisit ? 700 : 400,
                          color: p.realVisit ? th.text : th.textMute,
                        }}
                      >
                        {p.humanVisitCount > 0 ? p.humanVisitCount : '—'}
                      </span>
                      {p.visitCount > 0 && (
                        <span
                          title={p.lastUserAgent || 'Aucun user-agent enregistré'}
                          style={{ fontSize: 11, color: th.textFaint }}
                        >
                          {p.visitCount} clic{p.visitCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap', color: th.textMute, fontSize: 12.5 }}>
                    {formatDateTime(p.lastVisitAt)}
                  </td>
                  <td style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <button
                        type="button"
                        aria-label={`Copier le lien — ${p.name}`}
                        onClick={() => copyLink(p)}
                        style={actionBtn}
                      >
                        Copier le lien
                      </button>
                      <button
                        type="button"
                        aria-label={`Actions — ${p.name}`}
                        onClick={() => setMenuFor(p)}
                        style={kebabStyle(th.line, th.text)}
                      >
                        ⋮
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {/* ⚠️ Deux vides bien distincts : « la liste est vide » et « votre recherche ne
                  rend rien » n'appellent pas le même geste — confondus, on croit avoir perdu
                  ses 50 clubs alors qu'il suffit d'effacer trois lettres. */}
              {shownItems.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ ...cell, borderBottom: 'none', textAlign: 'center', padding: '40px 16px', color: th.textMute }}>
                    {query ? `Aucun club ne correspond à « ${query} ».` : 'Aucun club importé pour le moment.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {menuFor && (
        <ActionMenu
          label={`Actions — ${menuFor.name}`}
          items={menuItems(menuFor)}
          onClose={() => setMenuFor(null)}
        />
      )}

      {prepareFor && (
        <PrepareDemoDialog
          prospect={prepareFor}
          onClose={() => setPrepareFor(null)}
          onPrepared={(demo) => {
            setPrepareFor(null);
            // ⚠️ Les deux adresses, pas seulement celle du gérant : « Résultats à saisir » et
            // « à confirmer » sont des surfaces PAR JOUEUR, et personne ne peut les montrer
            // sans savoir avec quel compte se connecter.
            setNotice(`Démo prête : ${demo.slug}.palova.fr — le lien du prospect pointe désormais dessus. `
              + `Gérant : ${demo.ownerEmail} · Joueur : ${demo.playerEmail}`);
            load();
          }}
        />
      )}

      {mailsFor && (
        <DialogShell
          title={`Mails — ${mailsFor.name}`}
          width={880}
          error={mailsError}
          onClose={() => { setMailsFor(null); setMails(null); }}
          footer={(requestClose) => (
            <button type="button" onClick={requestClose} style={actionBtn}>Fermer</button>
          )}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <PillTabs
              size="sm"
              value={mailsKind}
              onChange={(v) => setMailsKind(v)}
              options={[
                { value: 'FIRST' as const, label: mailsFor.sentAt ? '1er mail ✓' : '1er mail' },
                { value: 'FOLLOW_UP' as const, label: mailsFor.followUpAt ? 'Relance ✓' : 'Relance' },
              ]}
            />

            {(() => {
              const lettre = mails && (mailsKind === 'FIRST' ? mails.first : mails.followUp);
              const partieLe = mailsKind === 'FIRST' ? mailsFor.sentAt : mailsFor.followUpAt;
              if (!lettre) {
                return (
                  <div style={{ padding: '40px 0', textAlign: 'center', color: th.textMute, fontSize: 13 }}>
                    {mailsError ? 'Rien à afficher.' : 'Composition de la lettre…'}
                  </div>
                );
              }
              return (
                <>
                  {/* Le sujet EST ce que le club voit dans sa boîte — il porte son nom. */}
                  <div style={{ fontSize: 13, color: th.textMute }}>
                    <span style={{ color: th.textFaint }}>Sujet · </span>
                    <strong style={{ color: th.text }}>{lettre.subject}</strong>
                  </div>
                  <div style={{ fontSize: 12.5, color: th.textFaint }}>
                    {partieLe
                      // ⚠️ Dit seulement quand la lettre est DÉJÀ partie : c'est le seul cas où
                      // l'aperçu peut ne plus correspondre à ce que le club a reçu. Sur une
                      // lettre à venir, il est fidèle par construction — l'afficher là serait
                      // du bruit qui ferait douter sans raison.
                      ? `Partie le ${formatDateTime(partieLe)} — affichée telle qu’elle partirait aujourd’hui : si le texte a changé depuis, ce n’est pas exactement ce qu’a reçu ce club.`
                      : 'Pas encore envoyée — c’est exactement ce que ce club recevra.'}
                  </div>
                  <EmailPreview html={lettre.html} />
                </>
              );
            })()}
          </div>
        </DialogShell>
      )}

      {cardFor && (
        <ProspectCardDialog
          prospect={cardFor}
          onClose={() => setCardFor(null)}
          onSaved={() => { setCardFor(null); load(); }}
        />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title="Supprimer la démonstration ?"
          message={`Le club de démonstration de ${confirmRemove.name} et tout son contenu seront supprimés définitivement. Le lien déjà envoyé ne montrera plus rien.`}
          confirmLabel="Supprimer"
          busy={busy}
          onConfirm={() => removeDemo(confirmRemove)}
          onCancel={() => setConfirmRemove(null)}
        />
      )}

      {/* ⚠️ Confirmation obligatoire : ces lettres partent sous le nom d'Emil, à de vrais
          clubs, immédiatement, et ne se rattrapent pas. */}
      {confirmSend && (
        <ConfirmDialog
          title={`Envoyer ${sendCount} mail${sendCount > 1 ? 's' : ''} de prospection ?`}
          message={`${sendCount === 1 ? 'Il part' : 'Ils partent'} tout de suite, sous votre nom, à ${sendCount === 1 ? 'un club réel' : 'des clubs réels'} — les clubs jamais écrits d’abord, puis les relances. C’est irréversible.`}
          confirmLabel="Envoyer maintenant"
          busy={busy}
          onConfirm={sendBatch}
          onCancel={() => setConfirmSend(false)}
        />
      )}

      {/* ⚠️ Même exigence que le lot : ça part tout de suite, sous le nom d'Emil, à un club
          réel, et ne se rattrape pas. */}
      {confirmSendTo && (
        <ConfirmDialog
          title={confirmSendTo.kind === 'FIRST' ? 'Envoyer le premier email ?' : 'Envoyer la relance ?'}
          message={`${confirmSendTo.kind === 'FIRST' ? 'Le premier email part' : 'La relance part'} tout de suite, sous votre nom, à ${confirmSendTo.prospect.name}. C’est irréversible.`}
          // ⚠️ Jamais le simple « Envoyer » : le bouton du bandeau porte déjà ce nom, et les
          // deux resteraient à l'écran en même temps — le libellé doit rester unique.
          confirmLabel={confirmSendTo.kind === 'FIRST' ? 'Envoyer le premier email' : 'Envoyer la relance'}
          busy={busy}
          onConfirm={() => sendTo(confirmSendTo.prospect, confirmSendTo.kind)}
          onCancel={() => setConfirmSendTo(null)}
        />
      )}

      {confirmReset && (
        <ConfirmDialog
          title="Remettre la démonstration à neuf ?"
          message={`Le décor de ${confirmReset.label} sera reconstruit : les réservations, alertes et messages laissés par les visiteurs seront effacés. Comptez une quarantaine de secondes.`}
          confirmLabel="Remettre à neuf"
          busy={busy}
          onConfirm={() => resetDemo(confirmReset.slug)}
          onCancel={() => setConfirmReset(null)}
        />
      )}

      {convertFor && (
        <DialogShell
          title={`Convertir en vrai club — ${convertFor.name}`}
          width={560}
          error={convertError}
          onClose={() => setConvertFor(null)}
          footer={(requestClose) => (
            <>
              <button type="button" onClick={requestClose} style={actionBtn}>Annuler</button>
              <button
                type="button"
                disabled={busy || !convertEmail.trim()}
                onClick={() => convertDemo(convertFor, convertEmail.trim())}
                style={{
                  ...actionBtn, background: th.accent, color: th.onAccent, borderColor: th.accent,
                  opacity: busy || !convertEmail.trim() ? 0.55 : 1,
                }}
              >
                Convertir
              </button>
            </>
          )}
        >
          <p style={{ fontSize: 14, color: th.textMute, margin: '0 0 14px', lineHeight: 1.55 }}>
            Les adhérents, réservations, tournois et animations de démonstration seront supprimés.
            Le club, ses terrains, ses horaires, ses tarifs et son identité visuelle sont conservés.
            Son adresse passe de <strong style={{ fontFamily: th.fontMono }}>{convertFor.demoSlug}</strong> à{' '}
            <strong style={{ fontFamily: th.fontMono }}>{(convertFor.demoSlug || '').replace(/^demo-/, '')}</strong> ;
            l’ancienne continue de rediriger, le lien déjà envoyé reste donc valable.
          </p>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: th.textMute, marginBottom: 5 }} htmlFor="cv-email">
            Adresse email du gérant
          </label>
          <input
            id="cv-email"
            value={convertEmail}
            onChange={(e) => setConvertEmail(e.target.value)}
            placeholder="gerant@son-club.fr"
            style={{
              width: '100%', padding: '9px 12px', borderRadius: 9,
              border: `1px solid ${th.line}`, background: th.surface, color: th.text, fontSize: 14,
            }}
          />
          <div style={{ fontSize: 12.5, color: th.textFaint, marginTop: 6 }}>
            Ce compte Palova doit déjà exister — il devient gérant du club. Rien d’autre n’est
            modifié sur son compte.
          </div>
        </DialogShell>
      )}
    </div>
  );
}

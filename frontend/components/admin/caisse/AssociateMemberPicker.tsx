'use client';
import { useEffect, useState } from 'react';
import { api, ClubMemberSearchResult, Member, CreateMemberBody, MEMBER_LIST_MAX, UserLevel } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { LevelChip } from '@/components/player/LevelChip';
import { colorForSeed } from '@/lib/theme/playerColors';
import { SheetShell } from '@/components/ui/SheetShell';
import { PillChoice } from '@/components/profile/ProfileFields';

interface Row { id: string; firstName: string; lastName: string; level: UserLevel | null }

/**
 * Sélecteur « associer un membre » de la Caisse express : même liste que l'ajout d'un joueur sur
 * une partie ouverte (annuaire des membres ACTIFS, avatars + niveau) MAIS **sans** la rangée
 * « Mes amis ». On garde l'option « Créer un joueur » (client de passage non encore membre).
 * Repli défensif sur la liste locale `members` si l'annuaire est indisponible : un compte STAFF
 * de comptoir n'a pas forcément d'adhésion active, or `searchClubMembers` exige le caller membre
 * actif (sinon MEMBERSHIP_REQUIRED) — l'association doit rester possible dans tous les cas.
 *
 * ⚠️ **En CALQUE (`SheetShell`), comme le site joueur** depuis le 2026-09-01 (décision d'Emil,
 * qui revient sur l'encart en place du 2026-08-31) : même chrome que la feuille « Ajouter un
 * joueur » d'une partie ouverte (`components/match/AddPlayerSheet.tsx`) — bottom-sheet en mobile,
 * dialogue centré en desktop, fermeture par ✕ / voile / Échap. La liste tenait dans 240 px de
 * haut au milieu de la carte de réservation ; elle a maintenant la hauteur de l'écran.
 * ⚠️ Ce qui reste PROSCRIT est le menu FLOTTANT (`position: absolute` sous le champ), pas le
 * calque : `PlayerPicker` & co. gardent leur encart en place tant qu'ils vivent DANS un dialogue
 * (Ventes & journée, Planning, « Nouvel événement »), où empiler une feuille sur un dialogue
 * ferait fermer les deux d'un seul Échap.
 */
export function AssociateMemberPicker({ slug, token, excludeIds, members, onSelect, onCancel, onCreate, busy = false, title = 'Associer un membre' }: {
  slug: string;
  token: string;
  /** Titre de la feuille (ex. « Remplacer Léa Roy »). */
  title?: string;
  /** Ids (userId) à masquer : titulaire + participants déjà présents. */
  excludeIds: string[];
  /** Repli local (membres du club chargés par la page) si l'annuaire échoue. */
  members: Member[];
  onSelect: (userId: string) => void;
  onCancel: () => void;
  onCreate: (body: CreateMemberBody) => Promise<{ tempPassword: string | null; existed: boolean; userId: string }>;
  /** requête d'association en cours (sélection existante OU création) : désactive la liste, feedback immédiat. */
  busy?: boolean;
}) {
  const { th } = useTheme();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<ClubMemberSearchResult[]>([]);
  const [fellBack, setFellBack] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState<{ firstName: string; lastName: string; email: string; phone: string; sex: 'MALE' | 'FEMALE' | null }>(
    { firstName: '', lastName: '', email: '', phone: '', sex: null },
  );
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [createMsg, setCreateMsg] = useState<string | null>(null);
  // Ligne cliquée : feedback immédiat (avant même la résolution réseau), remis à zéro
  // dès que le parent n'est plus busy (succès → composant démonté ; échec → réessai possible).
  const [pickedId, setPickedId] = useState<string | null>(null);
  useEffect(() => { if (!busy) setPickedId(null); }, [busy]);

  // Annuaire des membres actifs (mêmes API que PartnerSearch / AddPlayerSheet), débounce 250 ms ;
  // vide → liste complète. Un échec (MEMBERSHIP_REQUIRED…) bascule sur le repli local.
  useEffect(() => {
    if (showCreate) return;
    const query = q.trim();
    const handle = setTimeout(() => {
      api.searchClubMembers(slug, query, token)
        .then((r) => { setResults(r); setFellBack(false); })
        .catch(() => setFellBack(true));
    }, query ? 250 : 0);
    return () => clearTimeout(handle);
  }, [q, slug, token, showCreate]);

  const ql = q.trim().toLowerCase();
  const rows: Row[] = fellBack
    ? members
        .filter((m) => m.status === 'ACTIVE' && !excludeIds.includes(m.userId) && (!ql || `${m.firstName} ${m.lastName}`.toLowerCase().includes(ql)))
        .slice(0, MEMBER_LIST_MAX)
        .map((m) => ({ id: m.userId, firstName: m.firstName, lastName: m.lastName, level: null }))
    : results
        .filter((m) => !excludeIds.includes(m.id))
        .slice(0, MEMBER_LIST_MAX)
        .map((m) => ({ id: m.id, firstName: m.firstName, lastName: m.lastName, level: m.level ?? null }));

  const input = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 } as const;

  const submitCreate = async () => {
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()) { setCreateErr('Prénom, nom et email sont requis.'); return; }
    setCreating(true);
    try {
      setCreateErr(null);
      const r = await onCreate({
        firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(),
        phone: form.phone.trim() || undefined,
        // ⚠️ Non renseigné = champ ABSENT, jamais `null` : le serveur ne comble un trou que sur
        // une valeur reçue, et un compte déjà existant ne doit rien se faire réécrire.
        ...(form.sex ? { sex: form.sex } : {}),
      });
      setCreateMsg(r.existed
        ? 'Ce joueur avait déjà un compte — rattaché au club.'
        : `Compte créé — mot de passe temporaire : ${r.tempPassword ?? '—'}`);
      setShowCreate(false);
    } catch (e) { setCreateErr((e as Error).message); }
    finally { setCreating(false); }
  };

  // En-tête commun aux deux écrans de la feuille (liste / création) : le ✕ est la sortie,
  // le voile et Échap font la même chose (chrome `SheetShell`).
  const header = (heading: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, padding: '2px 2px 0' }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 800, color: th.text }}>{heading}</span>
      <button type="button" onClick={onCancel} aria-label="Fermer"
        style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 4 }}>✕</button>
    </div>
  );

  if (showCreate) {
    return (
      <SheetShell onClose={onCancel} label="Créer un joueur">
        {header('Créer un joueur')}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input aria-label="Prénom" placeholder="Prénom" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} style={{ ...input, flex: 1, minWidth: 120 }} />
          <input aria-label="Nom" placeholder="Nom" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} style={{ ...input, flex: 1, minWidth: 120 }} />
        </div>
        <input aria-label="Email" type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={{ ...input, width: '100%', boxSizing: 'border-box' }} />
        <input aria-label="Téléphone" placeholder="Téléphone (optionnel)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={{ ...input, width: '100%', boxSizing: 'border-box' }} />
        {/* ⚠️ Le sexe se demande ICI, à la création, et pas seulement dans la fiche membre :
            sans lui le joueur naît `sex: null` et se voit refuser l'entrée d'une partie
            Féminine ou Mixte (`SEX_REQUIRED`) — un refus que le comptoir ne peut pas
            expliquer. Facultatif malgré tout : l'inscription joueur ne le demande pas non
            plus, et un client de passage qu'on encaisse ne doit pas buter sur un champ. */}
        <PillChoice<'MALE' | 'FEMALE'>
          label="Sexe" value={form.sex} onChange={(v) => setForm({ ...form, sex: v })}
          options={[{ value: 'MALE', label: 'Homme' }, { value: 'FEMALE', label: 'Femme' }]}
        />
        {createErr && <div style={{ color: th.danger, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{createErr}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" onClick={submitCreate} disabled={creating} style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 }}>{creating ? 'Création…' : 'Créer le joueur'}</button>
          <button type="button" onClick={() => setShowCreate(false)} style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5 }}>Annuler</button>
        </div>
        </div>
      </SheetShell>
    );
  }

  return (
    <SheetShell onClose={onCancel} label={title}>
      {header(title)}
      {/* ⚠️ Le compte rendu de création se lit EN TÊTE (mot de passe temporaire, ou « ce joueur
          avait déjà un compte ») : posé sous la liste, il naissait hors de l'écran. */}
      {createMsg && <div style={{ marginBottom: 8, background: `${th.accent}22`, color: th.text, borderRadius: 10, padding: '8px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{createMsg}</div>}
      <div style={{ position: 'relative', marginBottom: 8 }}>
        <span aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
          <Icon name="search" size={16} color={th.textMute} />
        </span>
        <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="Rechercher un membre…"
          style={{ width: '100%', boxSizing: 'border-box', background: th.surface2, border: `1.5px solid ${th.accent}`, borderRadius: 10, padding: '11px 12px 11px 38px', fontFamily: th.fontUI, fontSize: 14.5, color: th.text, outline: 'none' }} />
      </div>
      {/* ⚠️ « Créer un joueur » est posé AU-DESSUS de la liste, jamais en pied : la liste n'est
          plus plafonnée à 240 px, un pied atterrirait donc sous des dizaines de membres, hors
          de vue au moment précis où l'on cherche un client de passage qui n'y figure pas. */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '2px 0 4px' }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.4 }}>Membres du club</span>
        <button type="button" onClick={() => { setForm({ firstName: '', lastName: '', email: '', phone: '', sex: null }); setCreateErr(null); setShowCreate(true); }}
          style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>+ Créer un joueur</button>
      </div>
      {/* ⚠️ Pas de hauteur propre : la liste coule dans la feuille, qui porte le défilement
          (85 dvh). Un `maxHeight` ici rendrait DEUX zones défilantes imbriquées — c'était le
          repli nécessaire quand le sélecteur vivait au milieu de la carte de réservation. */}
      <div style={{ opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
        {rows.length === 0
          ? <div style={{ padding: '8px 6px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>Aucun membre trouvé.</div>
          : rows.map((m) => (
              <button key={m.id} type="button" disabled={busy} onClick={() => { setPickedId(m.id); onSelect(m.id); }}
                onMouseEnter={(e) => { e.currentTarget.style.background = th.surface2; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', cursor: busy ? 'default' : 'pointer', borderRadius: 10, padding: '8px 6px', fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
                <Avatar firstName={m.firstName} lastName={m.lastName} avatarUrl={null} size={28} color={colorForSeed(m.id)} />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{m.firstName} {m.lastName}</span>
                {pickedId === m.id
                  ? <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 600, color: th.accentInk, flexShrink: 0 }}>Association…</span>
                  : <LevelChip level={m.level} size="xs" />}
                <span aria-hidden style={{ width: 26, height: 26, borderRadius: '50%', background: `${th.accent}22`, color: th.accentInk, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 700, flexShrink: 0 }}>+</span>
              </button>
            ))}
      </div>
    </SheetShell>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import type { Member, CreateMemberBody } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { Avatar } from '@/components/ui/Avatar';
import { LevelChip } from '@/components/player/LevelChip';
import { colorForSeed } from '@/lib/theme/playerColors';
import { PillChoice } from '@/components/profile/ProfileFields';
import { SheetShell } from '@/components/ui/SheetShell';

export interface PlayerPickerProps {
  members: Member[];
  value: { firstName: string; lastName: string } | null;
  onSelect: (m: Member) => void;
  onClear: () => void;
  // Forme minimale requise par ce composant (il n'exploite que ces 2 champs) — les appelants
  // sont libres de renvoyer des champs additionnels (userId, member…) pour leur propre usage.
  onCreate: (body: CreateMemberBody) => Promise<{ tempPassword: string | null; existed: boolean }>;
  placeholder?: string;
  /** mutation en cours côté appelant (sélection existante OU création) : désactive la liste, feedback immédiat. */
  busy?: boolean;
  /** ⚠️ Le picker vit DANS un `DialogShell` (Échap y ferme déjà tout, et écoute `window`) :
   * garder l'ANCIEN encart en place, jamais une feuille — empiler deux calques qui écoutent
   * chacun `window` fermerait les DEUX d'un seul Échap. Seul `CreateEventModal` est dans ce
   * cas ; partout ailleurs (Ventes & journée, Caisse › Détails, Planning) le picker vit à même
   * la page ou dans un calque bespoke qui n'écoute pas Échap, donc en feuille (2026-09-01). */
  inline?: boolean;
}

// "Jean Dupont" → { firstName: 'Jean', lastName: 'Dupont' } ; un seul mot → prénom.
function splitName(q: string): { firstName: string; lastName: string } {
  const parts = q.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] ?? '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function PlayerPicker({ members, value, onSelect, onClear, onCreate, placeholder, busy = false, inline = false }: PlayerPickerProps) {
  const { th } = useTheme();
  const [query, setQuery]           = useState('');
  const [open, setOpen]             = useState(false);
  const [editing, setEditing]       = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm]             = useState<{ firstName: string; lastName: string; email: string; phone: string; sex: 'MALE' | 'FEMALE' | null }>(
    { firstName: '', lastName: '', email: '', phone: '', sex: null },
  );
  const [creating, setCreating]     = useState(false);
  const [createErr, setCreateErr]   = useState<string | null>(null);
  const [createMsg, setCreateMsg]   = useState<string | null>(null);
  const inputRef                    = useRef<HTMLInputElement>(null);
  // Ligne cliquée : feedback immédiat (avant même la résolution réseau), remis à zéro dès que
  // l'appelant n'est plus busy (succès → le picker repasse en mode chip ; échec → réessai possible).
  const [pickedId, setPickedId]     = useState<string | null>(null);
  useEffect(() => { if (!busy) setPickedId(null); }, [busy]);

  const valueKey = value ? `${value.firstName} ${value.lastName}` : '';
  // Changement de cible (autre résa / réinit) : on repart en mode « chip ».
  useEffect(() => { setEditing(false); setShowCreate(false); setOpen(false); }, [valueKey]);
  // Passage en édition (clic « Changer ») : focus le champ pour ouvrir la liste tout de suite
  // (mode encart seulement — en feuille, c'est `autoFocus` sur le champ interne qui s'en charge).
  useEffect(() => { if (inline && editing && !showCreate) inputRef.current?.focus(); }, [inline, editing, showCreate]);

  const showChip = !!value && !editing;

  // Liste visible dès le focus (parcourir les membres) OU dès qu'on tape ; vide → tous
  // les membres, sinon filtrés par nom/email. En feuille, la liste est simplement ce que
  // montre la feuille ouverte (`open`), la recherche vit dedans.
  const q = query.trim().toLowerCase();
  const showList = inline && !showChip && !showCreate && (open || q.length > 0);
  const listOpen = inline ? showList : open && !showChip;
  // ⚠️ Le TÉLÉPHONE entre dans la recherche : un INVITÉ porte une adresse de synthèse que
  // personne ne connaît, le téléphone est souvent la seule chose que le comptoir a de lui.
  const matches = listOpen && !showCreate
    ? (q ? members.filter((m) => `${m.firstName} ${m.lastName} ${m.email} ${m.phone ?? ''}`.toLowerCase().includes(q)) : members).slice(0, 8)
    : [];

  // L'encart s'ouvre SOUS le champ, dans le flux : quand le picker vit en bas d'une modale
  // scrollable (élèves du planning, Détails…), il naît hors de la zone visible et le
  // conteneur ne défile pas de lui-même → on l'amène en vue à l'ouverture. Mode encart seul.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (inline && showList) listRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [inline, showList]);

  // Fermer, c'est vider la recherche AUSSI : `showList` reste vrai tant qu'un texte est tapé
  // (la liste s'ouvre à la frappe même sans focus), donc `setOpen(false)` seul ne refermerait rien.
  const closeList = () => { setOpen(false); setEditing(false); setShowCreate(false); setQuery(''); };

  const pick = (m: Member) => { setPickedId(m.userId); setQuery(''); setOpen(false); setEditing(false); setCreateMsg(null); onSelect(m); };

  const openCreate = () => {
    const { firstName, lastName } = splitName(query);
    setForm({ firstName, lastName, email: '', phone: '', sex: null });
    setCreateErr(null);
    setShowCreate(true);
  };

  const submitCreate = async () => {
    // ⚠️ Un INVITÉ n'a pas d'email : la réservation par téléphone d'un non-membre est le cas le
    // plus banal d'un comptoir. Le serveur lui fabrique une adresse de synthèse (utils/guests.ts).
    if (!form.firstName.trim() || !form.lastName.trim() || (!form.email.trim() && !form.phone.trim())) {
      setCreateErr('Prénom, nom, et un email ou un téléphone sont requis.');
      return;
    }
    setCreating(true);
    try {
      setCreateErr(null);
      const r = await onCreate({
        firstName: form.firstName.trim(),
        lastName:  form.lastName.trim(),
        email:     form.email.trim() || undefined,
        phone:     form.phone.trim() || undefined,
        // ⚠️ Non renseigné = clé ABSENTE, jamais `null` : le serveur ne comble un trou que sur
        // une valeur reçue (un compte déjà existant ne se fait rien réécrire).
        ...(form.sex ? { sex: form.sex } : {}),
      });
      const guest = !form.email.trim();
      setCreateMsg(r.existed
        ? 'Ce joueur avait déjà un compte — rattaché au club.'
        : guest
          ? 'Invité créé — joignable au téléphone, sans compte à activer.'
          : `Compte créé — mot de passe temporaire à transmettre : ${r.tempPassword ?? '—'}`);
      setShowCreate(false);
      setEditing(false);
      setQuery('');
    } catch (e) {
      setCreateErr((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const input = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 } as const;
  // Champ de recherche « voyant » : loupe à gauche + bordure à l'accent du club + halo au focus.
  const searchInput = { ...input, border: `1.5px solid ${th.accent}`, borderRadius: 10, padding: '11px 12px 11px 38px', fontSize: 14.5, outline: 'none', boxShadow: open ? `0 0 0 3px ${th.accent}22` : 'none', transition: 'box-shadow .15s ease' } as const;

  const createForm = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Prénom" placeholder="Prénom" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} style={{ ...input, flex: 1, minWidth: 120 }} />
        <input aria-label="Nom" placeholder="Nom" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} style={{ ...input, flex: 1, minWidth: 120 }} />
      </div>
      <input aria-label="Email" type="email" placeholder="Email (vide pour un invité)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={{ ...input, width: '100%', boxSizing: 'border-box' }} />
      <input aria-label="Téléphone" placeholder="Téléphone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={{ ...input, width: '100%', boxSizing: 'border-box' }} />
      {/* ⚠️ Le TÉLÉPHONE est ce qui distingue un INVITÉ d'un licencié sans adresse (cf.
          `createMember`) : sans email ni téléphone, le serveur créerait un membre qu'on ne peut
          plus joindre du tout. La phrase l'annonce AVANT le clic, elle n'est pas décorative. */}
      <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute }}>
        Sans email, c&apos;est un <strong style={{ color: th.text }}>invité</strong> : il compte dans la partie
        et au comptoir, sans compte à activer — laissez alors son téléphone pour pouvoir le rappeler.
      </div>
      {/* ⚠️ Sans sexe, le joueur créé ici naît `sex: null` et se voit refuser l'entrée d'une
          partie Féminine ou Mixte (`SEX_REQUIRED`) — il ne se rattrape ensuite que dans la
          fiche membre. Facultatif : l'inscription joueur ne le demande pas non plus. */}
      <PillChoice<'MALE' | 'FEMALE'>
        label="Sexe" value={form.sex} onChange={(v) => setForm({ ...form, sex: v })}
        options={[{ value: 'MALE', label: 'Homme' }, { value: 'FEMALE', label: 'Femme' }]}
      />
      {createErr && <div style={{ color: th.danger, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{createErr}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={submitCreate} disabled={creating}
          style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600 }}>{creating ? 'Création…' : (!form.email.trim() && form.phone.trim() ? 'Créer l’invité' : 'Créer le joueur')}</button>
        <button type="button" onClick={() => setShowCreate(false)}
          style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5 }}>Annuler</button>
      </div>
    </div>
  );

  const memberRow = (m: Member) => (
    // Ligne « annuaire » alignée sur AddPlayerSheet du front (avatar + niveau + « + »), sans rangée « Mes amis ».
    <button key={m.userId} type="button" onClick={() => pick(m)}
      // Garde le focus dans le champ : après un ajout on enchaîne au clavier sur
      // le joueur suivant, sans avoir à recliquer dans la recherche.
      onMouseDown={(e) => e.preventDefault()}
      onMouseEnter={(e) => { e.currentTarget.style.background = th.surfaceHi; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
      style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: 10, padding: '8px 6px', fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
      <Avatar firstName={m.firstName} lastName={m.lastName} avatarUrl={m.avatarUrl ?? null} size={28} color={colorForSeed(m.userId)} />
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{m.firstName} {m.lastName}</span>
      <LevelChip level={m.level} size="xs" />
      <span aria-hidden style={{ width: 26, height: 26, borderRadius: '50%', background: `${th.accent}22`, color: th.accentInk, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 700, flexShrink: 0 }}>+</span>
    </button>
  );

  const trigger = (
    <>
      {busy && pickedId ? (
        // Sélection d'un membre existant en vol : retour immédiat (avant même la résolution
        // réseau) — la liste se referme déjà au clic, sans ce bandeau on aurait l'impression
        // que rien ne s'est passé pendant l'aller-retour.
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1px solid ${th.line}`, borderRadius: 8, padding: '8px 10px', opacity: 0.7 }}>
          <span style={{ flex: 1, fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>Sélection…</span>
        </div>
      ) : showChip ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1px solid ${th.line}`, borderRadius: 8, padding: '8px 10px' }}>
          <span style={{ flex: 1, fontFamily: th.fontUI, fontSize: 14, color: th.text }}>{value!.firstName} {value!.lastName}</span>
          <button type="button" onClick={() => { setEditing(true); setQuery(''); setOpen(true); onClear(); }}
            style={{ border: 'none', background: th.surface2, cursor: 'pointer', borderRadius: 8, padding: '3px 8px', color: th.textMute, fontSize: 12 }}>Changer</button>
        </div>
      ) : inline && showCreate ? (
        <div style={{ border: `1px solid ${th.line}`, borderRadius: 10, padding: 12 }}>{createForm}</div>
      ) : inline ? (
        <div style={{ position: 'relative' }}>
          <span data-testid="player-search-loupe" aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
            <Icon name="search" size={16} color={th.textMute} />
          </span>
          <input ref={inputRef} type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder ?? 'Rechercher un joueur…'}
            onFocus={() => setOpen(true)}
            style={{ ...searchInput, width: '100%', boxSizing: 'border-box' }} />
        </div>
      ) : (
        // ⚠️ Un BOUTON, jamais un champ tapable : cliquer OUVRE la feuille (`AssociateMemberPicker`,
        // `AddPlayerSheet`), la recherche vit dedans — même langage que le reste du site (2026-09-01).
        <button type="button" onClick={() => { setQuery(''); setOpen(true); }}
          style={{ ...searchInput, width: '100%', boxSizing: 'border-box', textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, position: 'relative' }}>
          <span aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
            <Icon name="search" size={16} color={th.textMute} />
          </span>
          <span style={{ color: th.textMute, paddingLeft: 26 }}>{placeholder ?? 'Rechercher un joueur…'}</span>
        </button>
      )}

      {/* Liste fermée EN MODE ENCART : le lien de création reste offert (il vit dans le pied
          de l'encart dès qu'elle est ouverte) — le masquer ici enterrerait le seul accès à
          « Créer un joueur ». En feuille, ce lien ne vit QUE dans la feuille ouverte. */}
      {inline && !showChip && !showCreate && !showList && (
        <button type="button" onClick={openCreate}
          style={{ marginTop: 6, border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>
          + Créer un joueur
        </button>
      )}
    </>
  );

  // ⚠️ Rendu du message de création : le mot de passe temporaire doit rester lisible même une
  // fois la feuille refermée (l'opérateur doit pouvoir le recopier) — `closeList` ne l'efface
  // donc jamais. En mode feuille, il vit DANS la feuille tant qu'elle est ouverte (sous le
  // voile sinon, invisible), et repasse sous le déclencheur une fois close ; en encart, il n'y
  // a pas de voile, une seule position suffit (après l'encart, comme avant le 2026-09-01).
  const createMsgBlock = createMsg && (
    <div style={{ marginTop: 8, background: `${th.accent}22`, color: th.text, borderRadius: 10, padding: '8px 11px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600 }}>{createMsg}</div>
  );

  if (inline) {
    return (
      <div style={{ position: 'relative' }}>
        {trigger}
        {showList && (
          // Encart EN PLACE, jamais un menu flottant (2026-08-31, décision d'Emil) : la liste
          // pousse le contenu qui suit au lieu de le recouvrir, exactement comme le sélecteur
          // de la Caisse avant le 2026-09-01. D'où le même chrome que la tuile là-bas
          // (surface2 + filet en `inset`) et un « Fermer » explicite : sans menu flottant, il
          // n'y a plus de « cliquer à côté » pour refermer. Réservé à `CreateEventModal`, dans
          // un `DialogShell` — une feuille empilée y fermerait les deux au même Échap.
          <div ref={listRef} style={{ marginTop: 6, background: th.surface2, borderRadius: 13, boxShadow: `inset 0 0 0 1px ${th.line}`, padding: 10 }}>
            <div style={{ maxHeight: 240, overflowY: 'auto' }}>
              {matches.length === 0
                ? <div style={{ padding: '8px 6px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>{members.length === 0 ? 'Aucun membre dans ce club.' : 'Aucun membre trouvé.'}</div>
                : matches.map(memberRow)}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 8 }}>
              <button type="button" onClick={openCreate}
                style={{ border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>+ Créer un joueur</button>
              <button type="button" onClick={closeList}
                style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: th.textFaint, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>Fermer</button>
            </div>
          </div>
        )}
        {createMsgBlock}
      </div>
    );
  }

  // ── mode feuille (défaut, 2026-09-01) — même chrome que AssociateMemberPicker/AddPlayerSheet ──
  return (
    <div style={{ position: 'relative' }}>
      {trigger}
      {!listOpen && createMsgBlock}
      {listOpen && (
        // ⚠️ Titre FIXE, pas le `placeholder` du déclencheur (« Cliquez pour voir les membres,
        // ou tapez un nom… » lu comme titre de feuille serait absurde) : le contexte (« Remplacer
        // X par… », « Réservation au nom de ») est déjà porté par la légende que pose l'appelant
        // au-dessus du déclencheur.
        <SheetShell onClose={closeList} label={showCreate ? 'Créer un joueur' : 'Ajouter un joueur'}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, padding: '2px 2px 0' }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 800, color: th.text }}>{showCreate ? 'Créer un joueur' : 'Ajouter un joueur'}</span>
            <button type="button" onClick={closeList} aria-label="Fermer"
              style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 4 }}>✕</button>
          </div>
          {showCreate ? createForm : (
            <>
              {createMsgBlock}
              <div style={{ position: 'relative', marginBottom: 8 }}>
                <span aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
                  <Icon name="search" size={16} color={th.textMute} />
                </span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus placeholder="Rechercher un membre…"
                  style={{ width: '100%', boxSizing: 'border-box', background: th.surface2, border: `1.5px solid ${th.accent}`, borderRadius: 10, padding: '11px 12px 11px 38px', fontFamily: th.fontUI, fontSize: 14.5, color: th.text, outline: 'none' }} />
              </div>
              {/* « + Créer un joueur » AU-DESSUS de la liste (même raison qu'`AssociateMemberPicker`,
                  2026-09-01) : en pied, il atterrit sous des dizaines de membres. */}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '2px 0 4px' }}>
                <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.4 }}>Membres du club</span>
                <button type="button" onClick={openCreate}
                  style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, padding: 0 }}>+ Créer un joueur</button>
              </div>
              <div style={{ opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
                {matches.length === 0
                  ? <div style={{ padding: '8px 6px', fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>{members.length === 0 ? 'Aucun membre dans ce club.' : 'Aucun membre trouvé.'}</div>
                  : matches.map(memberRow)}
              </div>
            </>
          )}
        </SheetShell>
      )}
    </div>
  );
}

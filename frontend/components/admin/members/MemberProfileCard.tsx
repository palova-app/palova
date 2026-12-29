'use client';
// Carte « Profil » du cockpit fiche membre 360 — composant PUR (aucun fetch, aucun
// appel api.* interne) : la page fournit le membre et le callback d'enregistrement.
import { useEffect, useState, CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { MemberHistory, UpdateMemberBody } from '@/lib/api';
import { Kicker, MEMBER_CARD_TINTS, memberCardStyle } from '@/components/admin/members/memberCardUi';
import { BirthDateField } from '@/components/ui/BirthDateField';
import { PillChoice } from '@/components/profile/ProfileFields';

export interface ProfileDraft {
  firstName: string; lastName: string; phone: string; address: string; postalCode: string; city: string;
  birthDate: string; sex: 'MALE' | 'FEMALE' | ''; membershipNo: string; note: string;
}

export function draftFromMember(m: MemberHistory['member']): ProfileDraft {
  return {
    firstName: m.firstName, lastName: m.lastName, phone: m.phone ?? '',
    address: m.address ?? '', postalCode: m.postalCode ?? '', city: m.city ?? '',
    birthDate: m.birthDate ?? '', sex: m.sex ?? '', membershipNo: m.membershipNo ?? '', note: m.note ?? '',
  };
}

export function bodyFromDraft(d: ProfileDraft): UpdateMemberBody {
  return {
    firstName: d.firstName.trim(), lastName: d.lastName.trim(),
    phone: d.phone.trim() || null, address: d.address.trim() || null,
    postalCode: d.postalCode.trim() || null, city: d.city.trim() || null,
    birthDate: d.birthDate || null, sex: d.sex || null, membershipNo: d.membershipNo.trim() || null,
    note: d.note.trim() || null,
  };
}

export function MemberProfileCard({ member, onSave, error }: {
  member: MemberHistory['member'];
  onSave: (body: UpdateMemberBody) => Promise<void>;
  error: string | null;
}) {
  const { th } = useTheme();
  const [draft, setDraft] = useState<ProfileDraft>(() => draftFromMember(member));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(draftFromMember(member)); }, [member.userId]);

  const input: CSSProperties = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 9, padding: '9px 10px', fontFamily: th.fontUI, fontSize: 14, width: '100%' };
  const label: CSSProperties = { fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.3, display: 'block', margin: '0 0 4px' };
  const full: CSSProperties = { gridColumn: '1 / -1' };
  const set = (k: keyof ProfileDraft, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  // Miroir de updateMembership (club.service.ts) : « un compte garde toujours un nom, jamais
  // vide » — sans ce contrôle, un prénom/nom effacé passait ici et retombait sur
  // « Vérifiez les champs saisis. » sans dire lequel des deux poser problème.
  const nameHint = !draft.firstName.trim() ? 'Le prénom ne peut pas être vide.'
    : !draft.lastName.trim() ? 'Le nom ne peut pas être vide.' : null;
  const save = async () => { setBusy(true); try { await onSave(bodyFromDraft(draft)); } finally { setBusy(false); } };

  return (
    <section aria-label="Profil" style={memberCardStyle(th)}>
      <Kicker color={MEMBER_CARD_TINTS.blue}>Profil</Kicker>
      {error && <div style={{ marginBottom: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.danger }}>{error}</div>}
      {/* Champs en grille 2 colonnes (adresse et note en pleine largeur) : le formulaire
          tient deux fois moins haut que l'ancienne pile verticale. */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px 8px' }}>
        <div><span style={label}>Prénom</span><input aria-label="Prénom" value={draft.firstName} onChange={(e) => set('firstName', e.target.value)} style={input} /></div>
        <div><span style={label}>Nom</span><input aria-label="Nom" value={draft.lastName} onChange={(e) => set('lastName', e.target.value)} style={input} /></div>
        <div><span style={label}>Téléphone</span><input aria-label="Téléphone" value={draft.phone} onChange={(e) => set('phone', e.target.value)} style={input} /></div>
        {/* Saisie au clavier, jamais un calendrier : voir components/ui/BirthDateField. */}
        <div>
          <span style={label}>Naissance</span>
          <BirthDateField
            value={draft.birthDate} onChange={(d) => set('birthDate', d)}
            ariaLabel="Date de naissance" inputStyle={input} hintSize={11.5}
          />
        </div>
        <div style={full}><span style={label}>Adresse</span><input aria-label="Adresse" value={draft.address} onChange={(e) => set('address', e.target.value)} style={input} /></div>
        <div><span style={label}>Code postal</span><input aria-label="Code postal" value={draft.postalCode} onChange={(e) => set('postalCode', e.target.value)} style={input} /></div>
        <div><span style={label}>Ville</span><input aria-label="Ville" value={draft.city} onChange={(e) => set('city', e.target.value)} style={input} /></div>
        <div><span style={label}>N° licence / adhérent</span><input aria-label="N° licence / adhérent" value={draft.membershipNo} onChange={(e) => set('membershipNo', e.target.value)} style={input} /></div>
        {/* ⚠️ MÊME liste que partout ailleurs sur le site (Créer un joueur, /me/profile ›
            Identité) — jamais un `<select>` natif : un seul langage pour « Sexe » (2026-09-01).
            Comme les autres pastilles Sexe/Côté/Main, elle POSE une valeur, elle ne l'efface
            jamais (aucune option « — ») ; sans elle le champ reste simplement à `null`.
            Pleine largeur : dans la colonne étroite, « Femme » retombait sur une 2e ligne. */}
        <div style={full}>
          <PillChoice<'MALE' | 'FEMALE'>
            label="Sexe" value={draft.sex || null}
            onChange={(v) => set('sex', v)}
            options={[{ value: 'MALE', label: 'Homme' }, { value: 'FEMALE', label: 'Femme' }]}
          />
        </div>
        <div style={full}><span style={label}>Note</span><textarea aria-label="Note" value={draft.note} onChange={(e) => set('note', e.target.value)} rows={2} style={{ ...input, resize: 'vertical' }} /></div>
      </div>
      <div style={{ fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, marginTop: 8 }}>L&apos;email ({member.email}) ne peut être modifié que par le joueur.</div>
      {nameHint && <div role="alert" style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, color: th.danger, marginTop: 8 }}>{nameHint}</div>}
      <button onClick={save} disabled={busy || nameHint !== null} style={{ width: '100%', border: 'none', cursor: (busy || nameHint !== null) ? 'default' : 'pointer', borderRadius: 11, padding: 11, marginTop: 10, fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, background: th.accent, color: th.onAccent, opacity: (busy || nameHint !== null) ? 0.5 : 1 }}>
        {busy ? 'Enregistrement…' : 'Enregistrer'}
      </button>
    </section>
  );
}

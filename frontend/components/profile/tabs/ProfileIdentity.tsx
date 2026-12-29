'use client';
import type { Sex, Sport, PlayingSide, Handedness } from '@/lib/api';
import { BirthDateField } from '@/components/ui/BirthDateField';
import { CardKicker } from '@/components/profile/CardKicker';
import { FieldShell, PillChoice, ProfileInput } from '@/components/profile/ProfileFields';
import { ProfileTabProps, useProfileStyles } from '@/components/profile/shared';
import { phoneLooksValid, postalCodeLooksValid } from '@/lib/meProfile';

interface Props extends ProfileTabProps {
  sports: Sport[];
  /** Licence : seconde ressource, rendue seulement si membre d'un club. */
  licence: string | null;
  clubName: string | null;
  onLicence: (v: string) => void;
}

export function ProfileIdentity({ profile, set, sports, licence, clubName, onLicence }: Props) {
  const { th, card } = useProfileStyles();
  const hint = { fontFamily: th.fontUI, fontSize: 12, color: th.textFaint };
  const phone = profile.phone ?? '';
  const phoneInvalid = phone.trim() !== '' && !phoneLooksValid(phone);
  const postalCode = profile.postalCode ?? '';
  const postalCodeInvalid = postalCode.trim() !== '' && !postalCodeLooksValid(postalCode);

  return (
    <>
      {sports.length > 0 && (
        <section style={card} aria-label="Sport préféré">
          <CardKicker>Sport préféré</CardKicker>
          {/* Pas de pastille « Aucun » : comme Sexe / Côté / Main, ces pastilles POSENT une
              valeur, elles ne l'effacent pas. Sans préférence, aucune n'est active — et le
              reste de l'app retombe déjà sur son défaut (cf. ProfileMenu, ClubReserve). */}
          <PillChoice
            label="Sport préféré"
            hideLabel
            value={profile.preferredSport?.id ?? null}
            onChange={(id) => set('preferredSport', sports.find((s) => s.id === id) ?? null)}
            options={sports.map((s) => ({ value: s.id, label: s.name }))}
          />
          <span style={hint}>Met en avant ce sport dans l&apos;app.</span>
        </section>
      )}

      <section style={card} aria-label="Informations">
        <CardKicker>Informations</CardKicker>
        <ProfileInput label="Téléphone" type="tel" value={phone} onChange={(v) => set('phone', v)} placeholder="06 39 98 00 01" maxWidth={220} />
        {phoneInvalid && <span style={{ ...hint, color: th.danger }}>Numéro de téléphone incomplet ou invalide.</span>}
        <ProfileInput label="Adresse" value={profile.address ?? ''} onChange={(v) => set('address', v)} placeholder="12 rue des Sports" />
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <div style={{ flex: '0 0 120px', minWidth: 0 }}>
            <ProfileInput label="Code postal" value={postalCode} onChange={(v) => set('postalCode', v)} placeholder="31000" inputMode="numeric" />
            {postalCodeInvalid && <span style={{ ...hint, color: th.danger }}>Code postal invalide (5 chiffres).</span>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <ProfileInput label="Ville" value={profile.city ?? ''} onChange={(v) => set('city', v)} placeholder="Toulouse" maxWidth={260} />
          </div>
        </div>
        {/* Saisie au clavier, jamais un calendrier : voir components/ui/BirthDateField. */}
        <BirthDateField
          value={profile.birthDate ? profile.birthDate.slice(0, 10) : ''}
          onChange={(d) => set('birthDate', d || null)}
          ariaLabel="Date de naissance"
          maxWidth={240}
          wrap={(input, focused) => (
            <FieldShell label="Date de naissance" focused={focused}>{input}</FieldShell>
          )}
        />
        <PillChoice<Sex>
          label="Sexe" value={profile.sex} onChange={(v) => set('sex', v)}
          options={[{ value: 'MALE', label: 'Homme' }, { value: 'FEMALE', label: 'Femme' }]}
        />
      </section>

      <section style={card} aria-label="Jeu">
        <CardKicker>Jeu</CardKicker>
        <PillChoice<PlayingSide>
          label="Côté" value={profile.playingSide} onChange={(v) => set('playingSide', v)}
          options={[{ value: 'LEFT', label: 'Gauche' }, { value: 'RIGHT', label: 'Droite' }, { value: 'BOTH', label: 'Les deux' }]}
        />
        <PillChoice<Handedness>
          label="Main" value={profile.dominantHand} onChange={(v) => set('dominantHand', v)}
          options={[{ value: 'RIGHT', label: 'Droitier' }, { value: 'LEFT', label: 'Gaucher' }]}
        />
        <span style={hint}>Facultatif — une préférence, jamais un critère qui filtre les parties.</span>
      </section>

      {licence !== null && (
        <section style={card} aria-label="Licence">
          <CardKicker>Licence{clubName ? ` · ${clubName}` : ''}</CardKicker>
          <ProfileInput label="N° de licence / adhérent" value={licence} onChange={onLicence} placeholder="Ex. 7512345" maxWidth={260} />
        </section>
      )}
    </>
  );
}

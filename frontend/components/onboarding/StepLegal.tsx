'use client';
import { useState } from 'react';
import { api, ClubAdminDetail } from '@/lib/api';
import { DIRECTORY_NAME, TOURNAMENT_CALENDAR } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { WIZ, WizHeader, WizError, WizActions, WizLabel } from './wizardUi';

/** Formes juridiques courantes d'un club de padel. Suggestions, pas contrainte : la colonne est
 *  un `String` et /admin/pages accepte déjà n'importe quelle valeur — une liste fermée mentirait
 *  sur la règle réelle et bloquerait les formes exotiques. */
const LEGAL_FORMS = ['SAS', 'SASU', 'SARL', 'EURL', 'SA', 'SCI', 'Association loi 1901', 'Entreprise individuelle'];

/**
 * Étape 5 du wizard — le socle légal, sans lequel `listClubs` (et le calendrier national, et les
 * parties nationales) filtrent le club : il n'apparaît nulle part. C'est cette étape qui rend
 * vraie la promesse « en ligne » de l'étape suivante.
 *
 * ⚠️ Elle est PRÉ-REMPLIE, pas demandée : cinq des six champs du socle sont déjà connus de
 * Palova (SIRET saisi à la création, raison sociale renvoyée par l'API d'État, identité et
 * e-mail du gérant, téléphone du club). Seule la forme juridique est réellement nouvelle.
 */
export function StepLegal({ club, owner, clubId, token, onPatched, advance }: {
  club: ClubAdminDetail;
  /** Le gérant : il est le directeur de la publication par défaut, et son téléphone est celui
   *  qu'il a saisi à la création (`createClub` écrit le même `ownerPhone` sur `User.phone` et
   *  sur `Club.contactPhone` — ce dernier n'étant pas exposé au DTO admin, on lit le profil). */
  owner: { firstName: string; lastName: string; email: string; phone: string };
  clubId: string;
  token: string;
  onPatched: (club: ClubAdminDetail) => void;
  advance: () => void;
}) {
  const { th } = useTheme();
  const accent = club.accentColor;

  // Une valeur DÉJÀ saisie par le club l'emporte toujours sur la suggestion.
  // ⚠️ `siretLegalName` est vide quand l'API d'État était injoignable à la création : on se
  // dégrade alors en saisie normale plutôt que de prétendre une vérification qui n'a pas eu lieu.
  const [entityName, setEntityName] = useState(club.legalEntityName ?? club.siretLegalName ?? '');
  const [form, setForm] = useState(club.legalForm ?? '');
  const [representative, setRepresentative] = useState(
    club.legalRepresentative ?? `${owner.firstName} ${owner.lastName}`.trim(),
  );
  const [email, setEmail] = useState(club.legalEmail ?? owner.email ?? '');
  const [phone, setPhone] = useState(club.legalPhone ?? owner.phone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.adminUpdateClub(clubId, {
        legalEntityName: entityName.trim(),
        legalForm: form.trim(),
        legalRepresentative: representative.trim(),
        legalEmail: email.trim(),
        legalPhone: phone.trim(),
      }, token);
      onPatched(updated);
      advance();
    } catch { setError('Impossible d’enregistrer. Réessayez.'); }
    finally { setBusy(false); }
  };

  const inputStyle = {
    fontFamily: th.fontUI, fontSize: 14, color: WIZ.text, background: WIZ.card,
    border: `1px solid ${WIZ.line}`, borderRadius: 10, padding: '10px 12px',
  } as const;

  const field = (label: string, value: string, onChange: (v: string) => void) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: WIZ.mute }}>{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} style={inputStyle} />
    </label>
  );

  return (
    <div>
      <WizHeader accent={accent} surtitle={`Informations légales · ${club.name}`}
        title={<>Presque tout<br />est déjà rempli.</>}
        sub={`Sans ces informations, votre club n’apparaît ni dans ${DIRECTORY_NAME} ni dans ${TOURNAMENT_CALENDAR}, et ne peut pas encaisser en ligne. C’est une obligation légale, pas une exigence de Palova.`} />
      {error && <WizError>{error}</WizError>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {field('Raison sociale', entityName, setEntityName)}

        <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: WIZ.mute }}>Forme juridique</span>
          <input list="palova-legal-forms" value={form} onChange={(e) => setForm(e.target.value)}
            placeholder="SAS, Association loi 1901…" style={inputStyle} />
          <datalist id="palova-legal-forms">
            {LEGAL_FORMS.map((f) => <option key={f} value={f} />)}
          </datalist>
        </label>

        <div>
          <WizLabel>SIRET</WizLabel>
          <div style={{ fontFamily: th.fontMono, fontSize: 14, color: WIZ.mute }}>{club.siret}</div>
        </div>

        {field('Directeur de la publication', representative, setRepresentative)}
        {field('E-mail de contact', email, setEmail)}
        {field('Téléphone', phone, setPhone)}
      </div>

      <WizActions accent={accent} busy={busy} onNext={save} onSkip={advance} />
    </div>
  );
}

'use client';
import { useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, ProspectDemoInput, ProspectRow } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useDirtyForm } from '@/lib/hooks/useDirtyForm';
import { DialogShell } from '@/components/ui/DialogShell';
import { CLUB_ACCENT_FAMILIES } from '@/lib/theme/clubAccents';

/**
 * Monte la démonstration d'un club prospect à son enseigne.
 *
 * ⚠️ Ne demande QUE ce dont on est sûr : nom, adresse, logo, couleur, terrains, tarifs et
 * horaires. Les adhérents, tournois et animations restent le décor générique du moteur —
 * un tarif d'abonnement recopié de travers saute aux yeux du gérant et détruit la confiance,
 * là où un décor manifestement inventé ne prétend rien (décision du 2026-08-09).
 *
 * ⚠️ Les horaires sont l'exception : une grille qui ouvre à 8 h quand le club ouvre à 7 h se
 * remarque immédiatement.
 */

type Coverage = 'indoor' | 'semi' | 'outdoor';
interface CourtForm { coverage: Coverage; price: string; offPeakPrice: string }
interface DayForm { open: boolean; from: string; to: string }

/**
 * Ce que le serveur refuse, dit à l'opérateur.
 *
 * ⚠️ Le message générique « Vérifiez la fiche » était un contresens sur le cas le plus probable :
 * `DEMO_PASSWORD_MISSING` ne vient PAS de la fiche mais d'un réglage absent sur la machine — un
 * opérateur pouvait corriger son formulaire indéfiniment sans jamais s'en approcher. Vécu en
 * recette le 2026-08-10 : la préparation échouait, l'écran accusait la saisie.
 */
const PREPARE_ERRORS: Record<string, string> = {
  DEMO_PASSWORD_MISSING:
    "La fiche est bonne : c'est le serveur qui n'a pas de DEMO_PASSWORD. À poser dans l'environnement du backend, puis réessayer.",
  DEMO_ALREADY_PREPARED: 'Ce prospect a déjà une démo. Supprimez-la avant d’en préparer une autre.',
  SLUG_TAKEN: 'L’adresse du site est déjà prise. Changez le nom du club.',
  PROSPECT_NOT_FOUND: 'Ce prospect n’existe plus — rechargez la page.',
  VALIDATION_ERROR: 'La fiche est incomplète : nom, adresse et au moins un terrain sont attendus.',
};

const JOURS = [
  { n: 1, label: 'Lundi' }, { n: 2, label: 'Mardi' }, { n: 3, label: 'Mercredi' },
  { n: 4, label: 'Jeudi' }, { n: 5, label: 'Vendredi' }, { n: 6, label: 'Samedi' },
  { n: 7, label: 'Dimanche' },
];

const COVERAGE_LABEL: Record<Coverage, string> = {
  indoor: 'Couvert', semi: 'Semi-couvert', outdoor: 'Extérieur',
};

/** Quatre terrains : trois couverts, un extérieur. Le club le plus courant. */
const TERRAINS_PAR_DEFAUT: CourtForm[] = [
  { coverage: 'indoor', price: '25', offPeakPrice: '20' },
  { coverage: 'indoor', price: '25', offPeakPrice: '20' },
  { coverage: 'indoor', price: '25', offPeakPrice: '20' },
  { coverage: 'outdoor', price: '20', offPeakPrice: '16' },
];

/** Miroir de `demoSlugFor` (backend) : l'opérateur doit voir l'adresse AVANT d'envoyer. */
export function apercuSlug(nom: string): string {
  const body = (nom || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return body ? `demo-${body}` : '';
}

export interface PrepareDemoDialogProps {
  prospect: ProspectRow;
  onClose: () => void;
  /** ⚠️ Les DEUX comptes, pas seulement le gérant : « Résultats à saisir » et « à confirmer »
   *  sont des surfaces par joueur, et personne ne peut les montrer sans savoir avec quoi se
   *  connecter côté joueur. */
  onPrepared: (demo: { slug: string; ownerEmail: string; playerEmail: string }) => void;
}

export default function PrepareDemoDialog({ prospect, onClose, onPrepared }: PrepareDemoDialogProps) {
  const { th } = useTheme();
  const { token } = useAuth();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(prospect.name);
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(prospect.city ?? '');
  const [postalCode, setPostalCode] = useState('');
  const [accent, setAccent] = useState(CLUB_ACCENT_FAMILIES[0].shades[0].hex);
  const [courts, setCourts] = useState<CourtForm[]>(TERRAINS_PAR_DEFAUT);
  const [days, setDays] = useState<DayForm[]>(
    JOURS.map(() => ({ open: true, from: '08:00', to: '22:00' })),
  );
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slug = useMemo(() => apercuSlug(name), [name]);
  const dirty = useDirtyForm({ name, address, city, postalCode, accent, courts, days });

  function setCourt(i: number, patch: Partial<CourtForm>) {
    setCourts((cs) => cs.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  }
  function setDay(i: number, patch: Partial<DayForm>) {
    setDays((ds) => ds.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  }

  function fiche(): ProspectDemoInput | string {
    if (!name.trim()) return 'Le nom du club est obligatoire.';
    if (!address.trim()) return 'L’adresse est obligatoire.';
    if (!city.trim()) return 'La ville est obligatoire.';
    if (!postalCode.trim()) return 'Le code postal est obligatoire.';
    if (!courts.length) return 'Il faut au moins un terrain.';

    // ⚠️ Jour absent = FERMÉ : c'est la seule représentation du fermé côté horaires. On
    // n'envoie donc pas de jour « ouvert mais vide ».
    const weeklyHours: Record<number, { open: string; close: string }> = {};
    days.forEach((d, i) => {
      if (d.open) weeklyHours[JOURS[i].n] = { open: d.from, close: d.to };
    });
    if (!Object.keys(weeklyHours).length) return 'Le club doit ouvrir au moins un jour.';

    return {
      name: name.trim(), address: address.trim(), city: city.trim(),
      postalCode: postalCode.trim(), accent,
      courts: courts.map((c) => ({
        coverage: c.coverage,
        price: Number(c.price) || 0,
        offPeakPrice: Number(c.offPeakPrice) || 0,
      })),
      weeklyHours,
    };
  }

  async function submit() {
    if (!token) return;
    const f = fiche();
    if (typeof f === 'string') { setError(f); return; }

    setBusy(true); setError(null);
    try {
      const res = await api.platformPrepareDemo(prospect.id, f, token);
      // Le logo part APRÈS : la route a besoin de l'identifiant du club, qui n'existe pas
      // avant. Son échec ne doit pas faire échouer la préparation — tout le reste est monté.
      if (logo) {
        try { await api.platformUploadClubLogo(res.clubId, logo, token); } catch { /* logo à reprendre à la main */ }
      }
      onPrepared({ slug: res.slug, ownerEmail: res.ownerEmail, playerEmail: res.playerEmail });
    } catch (e) {
      setError(PREPARE_ERRORS[(e as Error).message]
        ?? 'Échec de la préparation. Vérifiez la fiche et réessayez.');
    } finally {
      setBusy(false);
    }
  }

  const field: React.CSSProperties = {
    width: '100%', padding: '9px 12px', borderRadius: 9,
    border: `1px solid ${th.line}`, background: th.surface, color: th.text, fontSize: 14,
  };
  const label: React.CSSProperties = {
    display: 'block', fontSize: 12.5, fontWeight: 700, color: th.textMute, marginBottom: 5,
  };
  const section: React.CSSProperties = {
    fontWeight: 700, color: th.text, fontSize: 15, margin: '20px 0 10px',
  };
  const btn: React.CSSProperties = {
    border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
    borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontSize: 13, fontWeight: 600,
  };

  return (
    <DialogShell
      title={`Préparer la démo — ${prospect.name}`}
      width={760}
      dirty={dirty}
      error={error}
      onClose={onClose}
      footer={(requestClose) => (
        <>
          {/* ⚠️ `requestClose`, jamais `onClose` : sinon « Annuler » jette la saisie sans un
              mot pendant que la croix, à 30 px, demande confirmation. */}
          <button type="button" onClick={requestClose} style={btn}>Annuler</button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            style={{
              ...btn, background: th.accent, color: th.onAccent, borderColor: th.accent,
              opacity: busy ? 0.55 : 1,
            }}
          >
            {busy ? 'Préparation…' : 'Préparer la démo'}
          </button>
        </>
      )}
    >
      <div style={section}>Identité</div>
      <div style={{ display: 'grid', gap: 12 }}>
        <div>
          <label style={label} htmlFor="pd-name">Nom du club</label>
          <input id="pd-name" style={field} value={name} onChange={(e) => setName(e.target.value)} />
          <div style={{ fontSize: 12.5, color: th.textFaint, marginTop: 5 }}>
            Adresse du site : <strong style={{ color: th.textMute, fontFamily: th.fontMono }}>{slug || '—'}</strong>
            .palova.fr — le préfixe ferme le site à clé et garde son vrai nom disponible pour le jour où il signe.
          </div>
        </div>
        <div>
          <label style={label} htmlFor="pd-address">Adresse</label>
          <input id="pd-address" style={field} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 12 }}>
          <div>
            <label style={label} htmlFor="pd-city">Ville</label>
            <input id="pd-city" style={field} value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <label style={label} htmlFor="pd-cp">Code postal</label>
            <input id="pd-cp" style={field} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
          </div>
        </div>
      </div>

      <div style={section}>Logo et couleur</div>
      {/* ⚠️ Input caché + bouton maison : aucun contrôle natif de fichier dans l'admin. */}
      <input
        ref={logoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style={{ display: 'none' }}
        aria-label="Choisir un logo"
        onChange={(e) => { setLogo(e.target.files?.[0] ?? null); e.target.value = ''; }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <button type="button" style={btn} onClick={() => logoInputRef.current?.click()}>
          {logo ? 'Changer le logo' : 'Importer le logo'}
        </button>
        <span style={{ fontSize: 13, color: th.textFaint }}>
          {logo ? logo.name : 'Aucun logo — le club apparaîtra sans logotype.'}
        </span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
        {CLUB_ACCENT_FAMILIES.flatMap((f) => f.shades).map((s) => (
          <button
            key={s.hex}
            type="button"
            aria-label={s.name}
            aria-pressed={accent === s.hex}
            onClick={() => setAccent(s.hex)}
            style={{
              width: 30, height: 30, borderRadius: 8, cursor: 'pointer', background: s.hex,
              border: accent === s.hex ? `3px solid ${th.text}` : `1px solid ${th.line}`,
            }}
          />
        ))}
      </div>

      <div style={section}>Terrains</div>
      <div style={{ display: 'grid', gap: 8 }}>
        {courts.map((c, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 110px 90px', gap: 8, alignItems: 'end' }}>
            <div>
              {i === 0 && <label style={label}>Couverture</label>}
              <select
                aria-label={`Couverture du terrain ${i + 1}`}
                style={field}
                value={c.coverage}
                onChange={(e) => setCourt(i, { coverage: e.target.value as Coverage })}
              >
                {(Object.keys(COVERAGE_LABEL) as Coverage[]).map((k) => (
                  <option key={k} value={k}>{COVERAGE_LABEL[k]}</option>
                ))}
              </select>
            </div>
            <div>
              {i === 0 && <label style={label}>Plein tarif</label>}
              <input
                aria-label={`Plein tarif du terrain ${i + 1}`}
                style={field} inputMode="decimal" value={c.price}
                onChange={(e) => setCourt(i, { price: e.target.value })}
              />
            </div>
            <div>
              {i === 0 && <label style={label}>Heure creuse</label>}
              <input
                aria-label={`Tarif heure creuse du terrain ${i + 1}`}
                style={field} inputMode="decimal" value={c.offPeakPrice}
                onChange={(e) => setCourt(i, { offPeakPrice: e.target.value })}
              />
            </div>
            <button
              type="button"
              aria-label={`Retirer le terrain ${i + 1}`}
              style={{ ...btn, opacity: courts.length > 1 ? 1 : 0.4 }}
              disabled={courts.length <= 1}
              onClick={() => setCourts((cs) => cs.filter((_, k) => k !== i))}
            >
              Retirer
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        style={{ ...btn, marginTop: 10 }}
        disabled={courts.length >= 12}
        onClick={() => setCourts((cs) => [...cs, { coverage: 'indoor', price: '25', offPeakPrice: '20' }])}
      >
        Ajouter un terrain
      </button>

      <div style={section}>Horaires</div>
      <div style={{ display: 'grid', gap: 7 }}>
        {JOURS.map((j, i) => (
          <div key={j.n} style={{ display: 'grid', gridTemplateColumns: '110px 1fr 1fr 110px', gap: 8, alignItems: 'center' }}>
            <span style={{ fontSize: 14, color: th.text }}>{j.label}</span>
            <input
              aria-label={`Ouverture le ${j.label.toLowerCase()}`}
              style={{ ...field, opacity: days[i].open ? 1 : 0.4 }}
              value={days[i].from}
              disabled={!days[i].open}
              onChange={(e) => setDay(i, { from: e.target.value })}
            />
            <input
              aria-label={`Fermeture le ${j.label.toLowerCase()}`}
              style={{ ...field, opacity: days[i].open ? 1 : 0.4 }}
              value={days[i].to}
              disabled={!days[i].open}
              onChange={(e) => setDay(i, { to: e.target.value })}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: th.textMute }}>
              <input
                type="checkbox"
                aria-label={`Fermé le ${j.label.toLowerCase()}`}
                checked={!days[i].open}
                onChange={(e) => setDay(i, { open: !e.target.checked })}
              />
              Fermé
            </label>
          </div>
        ))}
      </div>
    </DialogShell>
  );
}

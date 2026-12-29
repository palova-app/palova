'use client';
import { useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, ProspectRow } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useDirtyForm } from '@/lib/hooks/useDirtyForm';
import { DialogShell } from '@/components/ui/DialogShell';
import { DateField } from '@/components/ui/DateField';

/**
 * Le carnet de prospection d'un club : qui décroche, à quel numéro, quand rappeler, et ce qu'on
 * a appris.
 *
 * ⚠️ Au 04/09/2026 la campagne compte 49 lettres pour 0 réponse, et la plupart des adresses de
 * la liste sont des boîtes que personne ne possède (`contact@`, `accueil@`). La sortie n'est pas
 * de réécrire la lettre, c'est de trouver un nom — jusqu'ici le produit n'avait aucun endroit
 * pour le ranger. La colonne `note` existait en base depuis le début et n'était affichée nulle
 * part.
 *
 * ⚠️ Un champ vidé EFFACE (le serveur distingue « absent » de « vide ») : c'est voulu, un
 * numéro faux doit pouvoir partir.
 */
export default function ProspectCardDialog({
  prospect, onClose, onSaved,
}: {
  prospect: ProspectRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { th } = useTheme();
  const { token } = useAuth();
  const [contactName, setContactName] = useState(prospect.contactName ?? '');
  const [contactPhone, setContactPhone] = useState(prospect.contactPhone ?? '');
  // <input type="date"> attend `yyyy-mm-dd` ; on ne garde que la date, l'heure n'a pas de sens
  // pour « à rappeler le ».
  const [callback, setCallback] = useState(prospect.callbackAt ? prospect.callbackAt.slice(0, 10) : '');
  const [note, setNote] = useState(prospect.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = useDirtyForm({ contactName, contactPhone, callback, note });

  async function submit() {
    if (!token) return;
    setBusy(true); setError(null);
    try {
      await api.platformUpdateProspect(prospect.id, {
        contactName, contactPhone, note,
        // ⚠️ Le rappel part à midi UTC, jamais à minuit : à minuit local en heure d'été, la date
        // relue bascule sur la veille et le rappel se décale d'un jour tout seul.
        callbackAt: callback ? new Date(`${callback}T12:00:00`).toISOString() : null,
      }, token);
      onSaved();
    } catch (e) {
      setError(e instanceof Error && e.message === 'VALIDATION_ERROR'
        ? 'La date de rappel n’est pas lisible.'
        : 'L’enregistrement a échoué.');
    } finally { setBusy(false); }
  }

  const label: React.CSSProperties = {
    display: 'block', fontSize: 12, fontWeight: 700, color: th.textMute, marginBottom: 5,
  };
  const field: React.CSSProperties = {
    width: '100%', padding: '8px 11px', borderRadius: 9, fontSize: 13.5,
    border: `1px solid ${th.line}`, background: th.surface, color: th.text,
  };
  const btn: React.CSSProperties = {
    border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
    borderRadius: 9, padding: '7px 13px', cursor: 'pointer', fontSize: 13, fontWeight: 600,
  };

  return (
    <DialogShell
      title={`Carnet — ${prospect.name}`}
      width={520}
      dirty={dirty}
      error={error}
      onClose={onClose}
      footer={(requestClose) => (
        <>
          {/* ⚠️ `requestClose`, jamais `onClose` : sinon « Annuler » jette la saisie sans un mot
              pendant que la croix, à 30 px, demande confirmation. */}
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
            {busy ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </>
      )}
    >
      <div style={{ display: 'grid', gap: 13 }}>
        <div style={{ fontSize: 12.5, color: th.textFaint }}>
          Écrit à <strong style={{ color: th.textMute }}>{prospect.email}</strong>.
        </div>

        <div>
          <label style={label} htmlFor="pc-name">Qui décroche</label>
          <input
            id="pc-name" style={field} value={contactName}
            placeholder="Prénom Nom, et son rôle"
            onChange={(e) => setContactName(e.target.value)}
          />
        </div>

        <div>
          <label style={label} htmlFor="pc-phone">Téléphone</label>
          <input
            id="pc-phone" style={field} value={contactPhone} type="tel"
            placeholder="05 61 00 00 00"
            onChange={(e) => setContactPhone(e.target.value)}
          />
          {/* ⚠️ Cliquable : ce carnet se lit aussi depuis un téléphone, appeler doit être à un
              tap. Il ne s'affiche qu'une fois le numéro ENREGISTRÉ — appeler un numéro qu'on est
              en train de taper n'a pas de sens. */}
          {prospect.contactPhone && (
            <a
              href={`tel:${prospect.contactPhone.replace(/\s/g, '')}`}
              style={{
                display: 'inline-block', marginTop: 6, fontSize: 12.5, fontWeight: 700,
                color: th.accentInk, textDecoration: 'none',
              }}
            >
              Appeler {prospect.contactPhone}
            </a>
          )}
        </div>

        <div>
          {/* ⚠️ `DateField`, jamais `<input type="date">` : plus aucun contrôle natif du
              navigateur dans l'admin. (Les deux exceptions du produit sont les champs qui ont
              besoin d'une borne `min`, que DateField ne portait pas — ici il la porte, et on
              n'en a pas besoin.) */}
          <div style={label}>À rappeler le</div>
          <DateField value={callback} onChange={setCallback} ariaLabel="À rappeler le" />
          <div style={{ fontSize: 12, color: th.textFaint, marginTop: 5 }}>
            Tant que la date est passée, ce club remonte en tête de l’écran.
          </div>
        </div>

        <div>
          <label style={label} htmlFor="pc-note">Ce qu’on sait</label>
          <textarea
            id="pc-note" value={note} rows={5} maxLength={500}
            placeholder="« Déjà sous contrat avec X jusqu’en juin », « rappeler après 18 h », « c’est le trésorier qui décide »…"
            onChange={(e) => setNote(e.target.value)}
            style={{ ...field, resize: 'vertical', fontFamily: 'inherit' }}
          />
        </div>
      </div>
    </DialogShell>
  );
}

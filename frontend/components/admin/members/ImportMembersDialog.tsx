'use client';
import { useRef, useState, CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api } from '@/lib/api';
import { DialogShell } from '@/components/ui/DialogShell';
import { Btn } from '@/components/ui/atoms';
import { parseMembersCsv, type MemberImportParse } from '@/lib/admin/membersImport';

/**
 * Import du fichier adhérents (export ADOC de la FFT, ou n'importe quel tableur).
 *
 * ⚠️ En DEUX temps, toujours : on lit le fichier, on MONTRE ce qu'on a compris, puis seulement
 * on écrit. Un import de 400 lignes qu'on ne peut pas relire avant de valider est un import
 * qu'un gérant n'osera pas lancer.
 * ⚠️ Le fichier n'est jamais téléversé : il est lu dans le navigateur (`parseMembersCsv`, pur et
 * testable) et c'est un tableau JSON de lignes qui part au serveur, lequel revalide tout.
 * ⚠️ Monté sur `DialogShell` (voile FRÈRE du panneau) et pas sur un chrome maison : c'est le
 * montage immunisé contre « la modale se ferme si je relâche le clic à côté ».
 */
export function ImportMembersDialog({ clubId, token, onClose, onImported }: {
  clubId: string;
  token: string;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}) {
  const { th } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<MemberImportParse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ created: number; attached: number; rejected: Array<{ line: number; name: string; reason: string }> } | null>(null);

  const label: CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.3 };
  const note: CSSProperties = { fontFamily: th.fontUI, fontSize: 13, color: th.textMute, lineHeight: 1.6 };
  const card: CSSProperties = { background: th.surface2, borderRadius: 12, padding: '12px 14px', marginTop: 12 };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null); setDone(null);
    try {
      const text = await file.text();
      setFileName(file.name);
      setParsed(parseMembersCsv(text));
    } catch {
      setError('Fichier illisible.');
    }
  };

  const run = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setBusy(true); setError(null);
    try {
      const r = await api.adminImportMembers(clubId, parsed.rows, token);
      setDone({ created: r.created, attached: r.attached, rejected: r.rejected });
      setParsed(null);
      await onImported();
    } catch (e) {
      const m = (e as Error).message;
      setError(m === 'IMPORT_TOO_LARGE' ? 'Fichier trop volumineux : scindez-le en plusieurs parties.'
        : m === 'VALIDATION_ERROR' ? 'Aucune ligne exploitable dans ce fichier.'
        : m === 'FORBIDDEN' ? 'Réservé aux administrateurs du club.'
        : 'Import impossible.');
    } finally { setBusy(false); }
  };

  const rows = parsed?.rows ?? [];
  const withoutEmail = rows.filter((r) => !r.email).length;

  return (
    <DialogShell
      title="Importer le fichier adhérents"
      width={700}
      error={error}
      onClose={onClose}
      footer={(requestClose) => (
        <>
          <Btn type="button" variant="surface" onClick={requestClose}>{done ? 'Fermer' : 'Annuler'}</Btn>
          {!done && (
            <Btn type="button" onClick={run} disabled={busy || rows.length === 0}>
              {busy ? 'Import…' : rows.length > 0 ? `Importer ${rows.length} adhérent${rows.length > 1 ? 's' : ''}` : 'Importer'}
            </Btn>
          )}
        </>
      )}
    >
      {done ? (
        <div>
          <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: th.text }}>
            {done.created} compte{done.created > 1 ? 's' : ''} créé{done.created > 1 ? 's' : ''}
            {done.attached > 0 && `, ${done.attached} adhésion${done.attached > 1 ? 's' : ''} rattachée${done.attached > 1 ? 's' : ''}`}
          </div>
          {/* Un compte déjà joueur sur Palova n'est pas recréé : il rejoint le club, et ni son
              mot de passe ni son identité ne changent. */}
          {done.attached > 0 && (
            <div style={{ ...note, marginTop: 6 }}>
              Les comptes déjà existants sur Palova ont simplement rejoint votre club : leur mot de passe et leur identité n’ont pas changé.
            </div>
          )}
          {done.rejected.length > 0 && (
            <div style={card}>
              <div style={label}>{done.rejected.length} ligne{done.rejected.length > 1 ? 's' : ''} non importée{done.rejected.length > 1 ? 's' : ''}</div>
              <ul style={{ ...note, margin: '8px 0 0', paddingLeft: 18 }}>
                {done.rejected.slice(0, 12).map((r) => (
                  <li key={`${r.line}-${r.name}`}>Ligne {r.line} — {r.name} : {r.reason}</li>
                ))}
              </ul>
              {done.rejected.length > 12 && <div style={{ ...note, marginTop: 6 }}>… et {done.rejected.length - 12} autre{done.rejected.length - 12 > 1 ? 's' : ''}.</div>}
            </div>
          )}
        </div>
      ) : (
        <div>
          <div style={note}>
            Exportez la liste de vos licenciés depuis ADOC (ou n’importe quel tableur) et déposez le fichier ici.
            Les colonnes <strong>Prénom</strong> et <strong>Nom</strong> suffisent ; <em>Email</em>, <em>Téléphone</em>,
            <em> N° licence</em> et <em>Date de naissance</em> sont reprises si elles sont présentes, dans n’importe quel ordre.
          </div>

          {/* Input caché + bouton maison : aucun contrôle natif du navigateur dans l'admin. */}
          <input
            ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" style={{ display: 'none' }}
            aria-label="Choisir le fichier des adhérents"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }}
          />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
            <Btn type="button" variant="surface" onClick={() => fileRef.current?.click()}>
              {fileName ? 'Choisir un autre fichier' : 'Choisir un fichier'}
            </Btn>
            {fileName && <span style={{ ...note, color: th.text }}>{fileName}</span>}
          </div>

          {parsed && (
            <div style={card}>
              <div style={label}>Ce qui sera importé</div>
              <div style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 700, color: th.text, marginTop: 4 }}>
                {rows.length} adhérent{rows.length > 1 ? 's' : ''}
              </div>
              {/* Le cas normal, et il faut le DIRE : l'école de tennis n'a pas d'adresses, et un
                  membre sans email ne recevra jamais rien (ni rappel, ni diffusion). */}
              {withoutEmail > 0 && (
                <div style={{ ...note, marginTop: 6 }}>
                  Dont <strong>{withoutEmail}</strong> sans adresse email : ils apparaîtront dans votre fichier
                  membres, mais ne recevront aucun email (ni rappel, ni message du club) tant qu’une adresse
                  n’est pas renseignée.
                </div>
              )}
              {rows.length > 0 && (
                <ul style={{ ...note, margin: '8px 0 0', paddingLeft: 18 }}>
                  {rows.slice(0, 5).map((r, i) => (
                    <li key={i}>{r.firstName} {r.lastName}{r.email ? ` — ${r.email}` : ' — sans email'}{r.membershipNo ? ` — n° ${r.membershipNo}` : ''}</li>
                  ))}
                  {rows.length > 5 && <li>… et {rows.length - 5} autre{rows.length - 5 > 1 ? 's' : ''}.</li>}
                </ul>
              )}
              {parsed.errors.length > 0 && (
                <>
                  <div style={{ ...label, marginTop: 12 }}>{parsed.errors.length} ligne{parsed.errors.length > 1 ? 's' : ''} à revoir</div>
                  <ul style={{ ...note, margin: '6px 0 0', paddingLeft: 18 }}>
                    {parsed.errors.slice(0, 8).map((e, i) => <li key={i}>Ligne {e.line} : {e.reason}</li>)}
                    {parsed.errors.length > 8 && <li>… et {parsed.errors.length - 8} autre{parsed.errors.length - 8 > 1 ? 's' : ''}.</li>}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </DialogShell>
  );
}

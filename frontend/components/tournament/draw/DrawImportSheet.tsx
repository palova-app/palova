'use client';
import { useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { DialogShell } from '@/components/ui/DialogShell';
import { Btn } from '@/components/ui/atoms';
import type { RegistrationImportResult } from '@/lib/api';
import {
  importedPairWeight, importedPlayerLabel, parseRegistrationsCsv,
  type RegistrationImportParse,
} from '@/lib/tournament/registrationsImport';
import { drawErrorLabel } from '@/lib/tournament/tournamentDraw';
import { figure, heading, meta, rowRule, sectionRule } from '@/lib/tournament/tournamentTheme';

/**
 * **Importer le fichier d'inscriptions du club.**
 *
 * Le geste qui évite au juge-arbitre de ressaisir quarante binômes à la main : le
 * premier « non » qu'un J/A oppose à un logiciel.
 *
 * ⚠️ **Rien n'est téléversé** : le fichier est lu dans le navigateur
 * (`lib/tournament/registrationsImport.ts`, pur et testable), et ce sont des LIGNES en JSON qui partent.
 * Le serveur revalide chacune — l'aperçu ci-dessous n'est qu'un aperçu.
 *
 * ⚠️ **L'aperçu se montre AVANT d'écrire, et il montre ce qui sera écrit** : le découpage
 * prénom/nom d'un fichier à noms complets est une supposition (couper au premier espace), et
 * c'est au club de la valider d'un coup d'œil, pas à nous de la lui imposer en silence.
 */
export function DrawImportSheet({ onImport, onClose }: {
  onImport: (rows: RegistrationImportParse['rows']) => Promise<RegistrationImportResult>;
  onClose: () => void;
}) {
  const { th } = useTheme();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<RegistrationImportParse | null>(null);
  const [result, setResult] = useState<RegistrationImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setResult(null);
    setFileName(f.name);
    try {
      setParsed(parseRegistrationsCsv(await f.text()));
    } catch {
      // La lecture elle-même a échoué (fichier disparu, permission). Un classeur Excel, lui,
      // se lit très bien et ne lève RIEN : c'est le parseur qui le reconnaît et le dit.
      setParsed(null);
      setError('Fichier illisible.');
    }
  };

  const run = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setBusy(true);
    try {
      const out = await onImport(parsed.rows);
      // ⚠️ On ne referme PAS au succès : le compte rendu est la moitié de la valeur du geste.
      // Un import qui se ferme en silence laisse le J/A sans savoir ce qui est passé.
      setResult(out); setParsed(null);
    } catch (e) {
      // ⚠️ L'erreur se pose ICI, dans le pied du dialogue. Posée dans le bandeau de la coquille
      // (ce que faisait le hook), elle vivait DERRIÈRE le voile : le J/A appuyait sur
      // « Importer » et rien ne se passait.
      setError(drawErrorLabel(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogShell
      title="Importer les inscriptions"
      onClose={onClose}
      error={error}
      footer={(requestClose) => (
        <>
          <Btn variant="surface" onClick={requestClose}>{result ? 'Terminé' : 'Annuler'}</Btn>
          {!result && (
            <Btn variant="primary" onClick={() => void run()}
              disabled={busy || !parsed || parsed.rows.length === 0}>
              {busy ? 'Import en cours…' : parsed ? `Importer ${parsed.rows.length} binôme${parsed.rows.length > 1 ? 's' : ''}` : 'Importer'}
            </Btn>
          )}
        </>
      )}
    >
      {!result && (
        <>
          <p style={{ ...meta(th, 14), margin: '0 0 14px', lineHeight: 1.5 }}>
            Le fichier que le club vous envoie, au format CSV. Une ligne par binôme, dans
            n’importe quel ordre de colonnes.
          </p>

          {/* ⚠️ Input caché + bouton maison : aucun contrôle natif de navigateur dans le
              back-office (même motif que la galerie de `/admin/club` et `SettingsIdentity`). */}
          <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" hidden
            onChange={(e) => void pick(e.target.files?.[0])} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Btn variant="surface" onClick={() => fileRef.current?.click()}>Choisir un fichier</Btn>
            {fileName && <span style={meta(th, 13.5)}>{fileName}</span>}
          </div>

          <details style={{ marginTop: 16 }}>
            <summary style={{ ...meta(th, 13), cursor: 'pointer' }}>Colonnes reconnues</summary>
            <div style={{ ...meta(th, 13), marginTop: 8, lineHeight: 1.6 }}>
              Les deux joueurs, sous l’une ou l’autre forme : <b>Joueur 1</b> / <b>Joueur 2</b>
              {' '}(nom complet), ou <b>Prénom capitaine</b> / <b>Nom capitaine</b> et{' '}
              <b>Prénom coéquipier</b> / <b>Nom coéquipier</b>.<br />
              Facultatif : <b>Email…</b> et <b>Classement…</b> — le rang affiché par
              Ten’Up, pas les points. Il donne le poids de la paire, donc les têtes de série.
            </div>
          </details>

          {parsed && <Preview parse={parsed} />}
        </>
      )}

      {result && <Report result={result} />}
    </DialogShell>
  );
}

/** Ce qui sera écrit, et ce qui a été écarté — avant d'appuyer. */
function Preview({ parse }: { parse: RegistrationImportParse }) {
  const { th } = useTheme();
  return (
    <div style={{ marginTop: 18 }}>
      <h3 style={{ ...heading(th, 'section'), marginBottom: 2 }}>
        {parse.rows.length} binôme{parse.rows.length > 1 ? 's' : ''} à importer
      </h3>
      {parse.rows.length > 0 && (
        <p style={{ ...meta(th, 12.5), margin: '0 0 10px' }}>
          Vérifiez le découpage prénom / nom avant d’importer.
        </p>
      )}

      <ol style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 260, overflowY: 'auto' }}>
        {parse.rows.map((r, i) => (
          <li key={i} style={{ display: 'flex', gap: 12, padding: '7px 0', ...rowRule(th, i === parse.rows.length - 1) }}>
            <span style={{ ...figure(th, 11), color: th.textFaint, minWidth: 22, textAlign: 'right' }}>{i + 1}</span>
            <span style={{ flex: 1, minWidth: 0, fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
              {importedPlayerLabel(r.captain)} / {importedPlayerLabel(r.partner)}
            </span>
            {/* Le poids affiché est celui que le serveur ÉCRIRA (`importedPairWeight`), jamais
                une addition refaite ici : cf. son en-tête. */}
            {importedPairWeight(r) !== null && (
              <span style={{ ...figure(th, 12), color: th.textMute }}>
                poids {importedPairWeight(r)}
              </span>
            )}
          </li>
        ))}
      </ol>

      {parse.errors.length > 0 && (
        <div style={{ ...sectionRule(th), marginTop: 14, paddingTop: 10 }}>
          <h3 style={{ ...heading(th, 'section'), marginBottom: 6 }}>
            {parse.errors.length} ligne{parse.errors.length > 1 ? 's' : ''} écartée{parse.errors.length > 1 ? 's' : ''}
          </h3>
          {/* ⚠️ Le numéro est celui du TABLEUR (en-tête = ligne 1) : c'est le seul qui permette
              au club d'aller corriger la bonne ligne dans son fichier. */}
          {parse.errors.map((e, i) => (
            <div key={i} style={{ ...meta(th, 13), padding: '3px 0' }}>
              Ligne {e.line} — {e.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Le compte rendu du serveur. Il reste affiché : c'est la moitié de la valeur du geste. */
function Report({ result }: { result: RegistrationImportResult }) {
  const { th } = useTheme();
  return (
    <div>
      <h3 style={{ ...heading(th, 'section'), marginBottom: 4 }}>
        {result.created} binôme{result.created > 1 ? 's' : ''} inscrit{result.created > 1 ? 's' : ''}
        {result.created !== result.total && ` sur ${result.total}`}
      </h3>

      {result.unverified.length > 0 && (
        <div style={{ ...sectionRule(th), marginTop: 14, paddingTop: 10 }}>
          <h3 style={{ ...heading(th, 'section'), marginBottom: 2 }}>
            {result.unverified.length} binôme{result.unverified.length > 1 ? 's' : ''} à vérifier
          </h3>
          <p style={{ ...meta(th, 13), margin: '0 0 8px', lineHeight: 1.5 }}>
            {/* ⚠️ On ne refuse pas et on ne se tait pas : un fichier club dit rarement le sexe
                des joueurs, et refuser sur cette base rejetterait presque tout le fichier. */}
            Inscrits, mais leur sexe n’est pas renseigné : impossible de vérifier qu’ils
            correspondent au genre du tableau.
          </p>
          {result.unverified.map((u, i) => (
            <div key={i} style={{ ...meta(th, 13), padding: '3px 0' }}>Ligne {u.line} — {u.pair}</div>
          ))}
        </div>
      )}

      {result.rejected.length > 0 && (
        <div style={{ ...sectionRule(th), marginTop: 14, paddingTop: 10 }}>
          <h3 style={{ ...heading(th, 'section'), marginBottom: 6 }}>
            {result.rejected.length} binôme{result.rejected.length > 1 ? 's' : ''} refusé{result.rejected.length > 1 ? 's' : ''}
          </h3>
          {result.rejected.map((r, i) => (
            <div key={i} style={{ ...meta(th, 13), padding: '3px 0' }}>
              Ligne {r.line} — {r.pair} : {r.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

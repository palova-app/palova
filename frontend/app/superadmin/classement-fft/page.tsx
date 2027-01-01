'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, FftRankingStatus, FftFetchReport } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import { fftDateLabel, fftMonthLabel } from '@/lib/tournament/fftRanking';
import { parseFftCsv } from '@/lib/tournament/fftRankingCsv';

/** = FFT_ROWS_PER_CALL côté serveur (express.json garde sa limite de 100 ko). */
const CHUNK = 500;
const SEX_LABEL = { MALE: 'Hommes', FEMALE: 'Femmes' } as const;
/** Les 13 derniers mois, du plus récent au plus ancien (`AAAA-MM`). */
function recentMonths(now = new Date()): string[] {
  return Array.from({ length: 13 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

const CSV_ERR = {
  COLUMNS: 'Colonnes manquantes : utilisez le CSV produit par backend/scripts/fftRankingPdfToCsv.ts.',
  EMPTY: 'Fichier vide.',
} as const;

/** Classement FFT : ce qui est chargé, ce qui est attendu, le journal, et l'import de repli. */
export default function SuperAdminFftRankingPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const [status, setStatus] = useState<FftRankingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<FftFetchReport | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [month, setMonth] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try { setError(null); setStatus(await api.platformFftStatus(token)); } catch (e) { setError((e as Error).message); }
  }, [token]);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  const fetchNow = async () => {
    if (!token) return;
    setBusy('Recherche du classement…'); setReport(null);
    try { setReport(await api.platformFftFetchNow(token)); await load(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };

  const importCsv = async (file: File) => {
    if (!token) return;
    if (!/^\d{4}-\d{2}$/.test(month)) { setError('Choisissez d’abord le mois du classement.'); return; }
    const parsed = parseFftCsv(await file.text());
    if ('error' in parsed) { setError(parsed.error === 'ROW' ? `Ligne ${parsed.line} illisible.` : CSV_ERR[parsed.error]); return; }
    setError(null);
    try {
      for (const sex of ['MALE', 'FEMALE'] as const) {
        const rows = parsed[sex];
        if (!rows.length) continue;
        const { id } = await api.platformFftBeginImport({ month, sex, total: rows.length, exportedAt: parsed.exportedAt, sourceLabel: file.name }, token);
        for (let i = 0; i < rows.length; i += CHUNK) {
          setBusy(`${SEX_LABEL[sex]} : ${Math.min(i + CHUNK, rows.length).toLocaleString('fr-FR')} / ${rows.length.toLocaleString('fr-FR')}`);
          await api.platformFftAppendRows(id, rows.slice(i, i + CHUNK), token);
        }
        await api.platformFftCompleteImport(id, token);
      }
      await load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };

  const text = { fontFamily: th.fontUI, color: th.text } as const;
  const mute = { fontFamily: th.fontUI, color: th.textMute, fontSize: 13.5, margin: 0 } as const;
  const next = status?.next;

  return (
    <div style={{ maxWidth: 900, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <h1 style={{ ...text, fontSize: 28, fontWeight: 700, margin: 0 }}>Classement FFT</h1>

      {status?.late && next && (
        <p role="alert" style={{ ...dangerBanner(th), margin: 0 }}>
          {`Le classement de ${fftMonthLabel(next.month)} devait sortir le ${fftDateLabel(next.date)}${next.official ? '' : ' (estimation)'} et n'est pas chargé.`}
        </p>
      )}
      {error && <p style={{ ...dangerBanner(th), margin: 0 }}>{error}</p>}

      {status && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(['MALE', 'FEMALE'] as const).map((sex) => {
            const i = status.imports[sex];
            return (
              <p key={sex} style={{ ...text, margin: 0 }}>
                <strong>{SEX_LABEL[sex]}</strong>{' — '}
                {i
                  ? `${fftMonthLabel(i.month)} · ${i.rowCount.toLocaleString('fr-FR')} joueurs · ${i.publishedOfficial ? 'publié le' : 'publication estimée au'} ${fftDateLabel(i.publishedAt)}${i.exportedAt ? ` · fichier du ${fftDateLabel(i.exportedAt)}` : ''}`
                  : 'aucun import'}
              </p>
            );
          })}
          {next && <p style={mute}>{`Prochaine publication : ${fftDateLabel(next.date)}${next.official ? '' : ' (estimation)'} (${fftMonthLabel(next.month)})`}</p>}
        </section>
      )}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ ...text, fontSize: 18, margin: 0 }}>Chargement automatique</h2>
        <p style={mute}>À l’arrêt : aucune source fiable. Les fichiers utilisés jusqu’au 31 décembre 2026 portaient des rangs faux, ils ne sont plus affichés nulle part.</p>
        <div><Btn onClick={fetchNow} disabled={!!busy}>Aller chercher maintenant</Btn></div>
        {report && (
          <ul style={{ ...text, margin: 0 }}>
            {report.results.map((r) => (
              <li key={r.sex}>{`${SEX_LABEL[r.sex]} : ${r.already ? 'déjà chargé' : r.ok ? 'chargé' : r.loadedMonth ? `${r.loadedMonth} chargé, ${report.month} pas encore publié` : r.reason === 'NOT_PUBLISHED_YET' ? `${report.month} pas encore publié` : r.reason === 'NO_SOURCE' ? 'aucune source réglée' : r.reason}`}</li>
            ))}
          </ul>
        )}
        {status && status.fetches.length > 0 && (
          <ul style={{ ...mute }}>
            {status.fetches.map((f) => (
              <li key={f.id}>{`${new Date(f.createdAt).toLocaleString('fr-FR')} · ${SEX_LABEL[f.sex]} ${f.month} · ${f.ok ? 'ok' : f.reason}`}</li>
            ))}
          </ul>
        )}
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ ...text, fontSize: 18, margin: 0 }}>Import à la main (repli)</h2>
        <p style={mute}>CSV produit par <code>backend/scripts/fftRankingPdfToCsv.ts</code>. Réimporter un mois le remplace.</p>
        <label style={mute}>
          Mois du classement{' '}
          <select aria-label="Mois du classement" value={month} onChange={(e) => setMonth(e.target.value)}
            style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text, background: th.surface, border: `1px solid ${th.textFaint}`, borderRadius: 10, padding: '7px 10px' }}>
            <option value="">Choisir le mois…</option>
            {recentMonths().map((m) => <option key={m} value={m}>{fftMonthLabel(m)}</option>)}
          </select>
        </label>
        <input ref={fileRef} aria-label="Fichier CSV du classement" type="file" accept=".csv,text/csv" style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
        <div><Btn variant="surface" onClick={() => fileRef.current?.click()} disabled={!!busy}>Choisir le fichier CSV</Btn></div>
        {busy && <p style={mute} aria-live="polite">{busy}</p>}
      </section>
    </div>
  );
}

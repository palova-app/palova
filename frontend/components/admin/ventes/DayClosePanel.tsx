'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { api, CashSessionDay } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { ACCENTS, DUE_TINT, SETTLED_TINT, moneyStyle, kicker, tintInk } from '@/lib/theme/theme';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { humanError } from '@/lib/errors';
import { Icon } from '@/components/ui/Icon';
import { SectionTitle } from '@/components/admin/ventes/SectionTitle';
import { CashSessionHistory } from './CashSessionHistory';

/**
 * La journée de caisse — le geste que tout comptoir fait à 22 h, et que Palova ne savait pas
 * faire : cette page n'affichait qu'un total en lecture.
 *
 * ⚠️ SEULES LES ESPÈCES SE COMPTENT. Carte, virement et en ligne se rapprochent par le relevé
 * de la BANQUE : demander au caissier de vérifier de l'argent qu'il n'a jamais eu en main
 * ferait de l'écart le montant de la journée entière. Le dire à l'écran, pas seulement dans
 * le code.
 *
 * ⚠️ UN ÉCART NE BLOQUE JAMAIS. Un comptoir a des écarts ; refuser la signature ferait
 * inventer un chiffre au caissier, exactement ce qu'un contrôle de caisse veut empêcher.
 *
 * ⚠️ FAIL-OPEN : une journée non ouverte n'empêche aucun encaissement. La carte propose
 * d'ouvrir, elle ne réclame rien.
 */
export function DayClosePanel({ date, onChanged }: { date: string; onChanged?: () => void }) {
  const { club } = useClub();
  return <DayCloseContent key={`${club?.id}:${date}`} date={date} onChanged={onChanged} />;
}

function DayCloseContent({ date, onChanged }: { date: string; onChanged?: () => void }) {
  const { th } = useTheme();
  const { token } = useAuth();
  const admin = isClubAdmin(useAdminRole());

  const [day, setDay] = useState<CashSessionDay | null>(null);
  const [floatDraft, setFloatDraft] = useState('');
  const [countDraft, setCountDraft] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const [reopenNote, setReopenNote] = useState('');
  const sequence = useRef(0);
  const writing = useRef(false);

  const { club } = useClub();
  const clubId = club?.id ?? null;

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    const seq = ++sequence.current;
    try {
      const d = await api.adminCashSession(clubId, date, token);
      if (sequence.current !== seq) return;
      setError(null);
      setDay(d);
      setNote(d.note ?? '');
      setCountDraft(d.countedCents === null ? '' : (d.countedCents / 100).toFixed(2).replace('.', ','));
      setFloatDraft(d.openingFloatCents ? (d.openingFloatCents / 100).toFixed(2).replace('.', ',') : '');
    } catch (e) { if (sequence.current === seq) setError(humanError(e)); }
  }, [token, clubId, date]);

  useEffect(() => {
    const requestSequence = sequence;
    // Lecture réseau ; expose aussi une erreur synchrone du client API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => { requestSequence.current++; };
  }, [load]);

  const run = async (fn: () => Promise<CashSessionDay>) => {
    if (writing.current) return;
    writing.current = true;
    const seq = ++sequence.current;
    setBusy(true);
    try {
      setError(null);
      const d = await fn();
      if (sequence.current !== seq) return;
      setDay(d);
      setCountDraft(d.countedCents === null ? '' : String(d.countedCents / 100));
      setNote(d.note ?? '');
      onChanged?.();
    } catch (e) { if (sequence.current === seq) setError(humanError(e)); }
    finally { writing.current = false; if (sequence.current === seq) setBusy(false); }
  };

  if (!token || !clubId) return null;
  if (!day) return <div role={error ? 'alert' : 'status'} style={{ padding: 18, background: th.surface, borderRadius: 16, color: error ? th.danger : th.textMute }}>
    {error ?? 'Chargement de la journée…'}
    {error && <button type="button" onClick={load} style={{ minHeight: 44, marginLeft: 12 }}>Réessayer</button>}
  </div>;

  const card = { background: th.surface, borderRadius: 16, padding: 18, boxShadow: th.shadow } as const;
  const label = { ...kicker(th), marginBottom: 4 };
  const field = {
    border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 10,
    padding: '10px 12px', fontFamily: th.fontUI, fontSize: 14, width: '100%',
    fontVariantNumeric: 'tabular-nums' as const,
  };

  // ⚠️ L'écart AFFICHÉ suit ce qu'on tape, pas ce qui est enregistré : sinon, pendant la
  // saisie, la couleur annonce l'inverse du montant écrit juste à côté.
  const saisi = countDraft.trim() !== '' ? toCents(countDraft.replace(',', '.')) : null;
  const variance = day.closed ? day.varianceCents : saisi !== null && day.expectedCents !== null ? saisi - day.expectedCents : day.varianceCents;
  const validMoney = (value: string) => /^\d{1,8}([.,]\d{1,2})?$/.test(value.trim());
  const ecartTint = variance === null || variance === 0 ? SETTLED_TINT : DUE_TINT;

  return (
    <div style={card}>
      <SectionTitle icon="euro" accent={ACCENTS.emerald} right={
        day.closed ? (
          <span style={{
            fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 10px',
            background: `${SETTLED_TINT}33`, color: th.settled,
          }}>Caisse close</span>
        ) : undefined
      }>
        Clôture de caisse
      </SectionTitle>

      {error && (
        <div role="alert" style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.danger, marginBottom: 10 }}>{error} <button type="button" disabled={busy} onClick={load} style={{ minHeight: 44 }}>Réessayer</button></div>
      )}

      {/* Ce que le tiroir devrait contenir, décomposé — le caissier doit pouvoir refaire
          l'addition de tête avant de compter. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 14 }}>
        {[
          ['Fond de caisse', day.openingFloatCents],
          ['Espèces encaissées', day.cashInCents],
          ['Espèces rendues', day.cashOutCents == null ? null : -day.cashOutCents],
        ].map(([l, v]) => (
          <div key={String(l)} style={{ display: 'flex', justifyContent: 'space-between', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
            <span>{l}</span>
            <span style={{ ...moneyStyle(th, 'md', 'mute') }}>{v == null ? 'Indisponible' : fmtEuros(v as number)}</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: `1px solid ${th.line}`, paddingTop: 8 }}>
          <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text }}>Attendu en espèces</span>
          <span style={{ ...moneyStyle(th, 'xl') }}>{day.expectedCents === null ? 'Indisponible' : fmtEuros(day.expectedCents)}</span>
        </div>
      </div>

      {/* ⚠️ Écrit à l'écran, pas seulement dans le code : sans cette phrase, le caissier
          cherche pourquoi le total de la journée ne correspond pas à ce qu'il compte. */}
      <p style={{ fontFamily: th.fontUI, fontSize: 11, color: th.textFaint, margin: '0 0 14px' }}>
        Espèces uniquement. La carte, le virement et le paiement en ligne se vérifient sur le
        relevé de banque, pas dans le tiroir.
      </p>

      {!day.open && !day.closed && (
        <>
          <div style={label}>Fond de caisse du matin</div>
          <input
            type="text" inputMode="decimal" value={floatDraft}
            aria-label="Fond de caisse" placeholder="0,00"
            onChange={(e) => setFloatDraft(e.target.value)}
            style={field}
          />
          <button
            type="button" disabled={busy || (!!floatDraft.trim() && !validMoney(floatDraft))}
            onClick={() => run(() => api.adminOpenCashSession(clubId, date, toCents(floatDraft.replace(',', '.')), token, day.version))}
            style={{
              marginTop: 10, width: '100%', height: 44, border: 'none', borderRadius: 11,
              background: th.accent, color: th.onAccent, cursor: busy ? 'default' : 'pointer',
              fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? 'Enregistrement…' : 'Ouvrir la journée'}
          </button>
        </>
      )}

      {day.open && (
        <>
          <div style={label}>Espèces comptées</div>
          <input
            type="text" inputMode="decimal" value={countDraft}
            aria-label="Espèces comptées" placeholder="0,00"
            onChange={(e) => setCountDraft(e.target.value)}
            style={field}
          />
          {countDraft.trim() !== '' && (
            <div style={{
              marginTop: 10, padding: '9px 12px', borderRadius: 11,
              background: `${ecartTint}1f`,
              fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
              color: tintInk(th.mode, ecartTint),
              display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8,
            }}>
              <span>Écart</span>
              <span style={{ ...moneyStyle(th, 'md'), color: tintInk(th.mode, ecartTint) }}>
                {variance === null ? 'Indisponible' : fmtEuros(variance)}
              </span>
            </div>
          )}
          <div style={{ ...label, marginTop: 12 }}>Note (facultative)</div>
          <input
            type="text" value={note}
            aria-label="Note de clôture" placeholder="Ex. un billet de 20 manquant"
            onChange={(e) => setNote(e.target.value)}
            style={field}
          />
          <button
            type="button" disabled={busy || !validMoney(countDraft)}
            onClick={() => run(() => api.adminCloseCashSession(
              clubId, date, toCents(countDraft.replace(',', '.')), note.trim() || null, token, day.version))}
            style={{
              marginTop: 10, width: '100%', height: 44, border: 'none', borderRadius: 11,
              background: th.accent, color: th.onAccent,
              cursor: busy || countDraft.trim() === '' ? 'default' : 'pointer',
              fontFamily: th.fontUI, fontSize: 14, fontWeight: 700,
              opacity: busy || countDraft.trim() === '' ? 0.5 : 1,
            }}
          >
            {busy ? 'Enregistrement…' : 'Clôturer la journée'}
          </button>
          {/* L'écart ne bloque pas — le dire, pour que personne n'ajuste son comptage. */}
          <p style={{ fontFamily: th.fontUI, fontSize: 11, color: th.textFaint, margin: '8px 0 0' }}>
            Un écart n’empêche pas de clôturer. Comptez ce que vous avez, notez pourquoi.
          </p>
        </>
      )}

      {day.closed && (
        <>
          {day.snapshotComplete === false && <p>Ancienne clôture : détails des flux indisponibles.</p>}
          {(day.liveCashInCents !== undefined && day.cashInCents !== null && (day.liveCashInCents !== day.cashInCents || day.liveCashOutCents !== day.cashOutCents)) && <p role="status">Des opérations ont été enregistrées depuis la clôture. Consultez le journal ; les montants signés sont conservés.</p>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
              <span>Compté</span>
              <span style={{ ...moneyStyle(th, 'md') }}>{day.countedCents === null ? 'Indisponible' : fmtEuros(day.countedCents)}</span>
            </div>
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'baseline',
              padding: '9px 12px', borderRadius: 11, background: `${ecartTint}1f`,
              fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: tintInk(th.mode, ecartTint),
            }}>
              <span>Écart</span>
              <span style={{ ...moneyStyle(th, 'md'), color: tintInk(th.mode, ecartTint) }}>
                {variance === null ? 'Indisponible' : fmtEuros(variance)}
              </span>
            </div>
          </div>
          {day.note && (
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '10px 0 0' }}>{day.note}</p>
          )}
          {/* La signature reste dans l’historique. Seul l’administrateur peut rouvrir. */}
          {admin && (
            <div>
            <label style={{ display: 'block', marginTop: 12 }}>Note de réouverture (facultative)
              <input value={reopenNote} onChange={(e) => setReopenNote(e.target.value)} maxLength={2000} style={field} />
            </label>
            <button
              type="button" disabled={busy}
              onClick={() => run(() => api.adminReopenCashSession(clubId, date, token, reopenNote, day.version))}
              style={{
                marginTop: 12, width: '100%', height: 44, borderRadius: 11,
                border: `1px solid ${th.line}`, background: 'transparent', color: th.textMute,
                cursor: busy ? 'default' : 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
              }}
            >
              <Icon name="repeat" size={14} />
              Rouvrir la journée
            </button>
            </div>
          )}
        </>
      )}
      <button type="button" aria-expanded={history} onClick={() => setHistory(!history)} style={{ minHeight: 44, marginTop: 12, color: th.accentInk, background: 'transparent', border: 'none', cursor: 'pointer' }}>Historique des clôtures et réouvertures</button>
      {history && <CashSessionHistory key={`${date}:${day.version}`} date={date} />}
    </div>
  );
}

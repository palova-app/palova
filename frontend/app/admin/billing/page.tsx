'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useEffect, useState, type CSSProperties } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { SELF_HOSTED } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, PlatformFeeStatement } from '@/lib/api';
import { formatCentsEur } from '@/lib/booking/platformFee';

/**
 * « Frais Palova » — relevé mensuel des frais de réservation en ligne que Stripe a retenus
 * pour Palova sur les paiements du club (0,10 € par place, payés par le joueur en plus du prix
 * du club). Remplace l'ancienne page « Abonnement Palova » (abonnement club supprimé le
 * 2026-11-28) à la même adresse, pour ne casser aucun lien.
 */

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const s = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function AdminPlatformFeesPage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;

  const [month, setMonth] = useState<string | undefined>(undefined);
  const [data, setData] = useState<PlatformFeeStatement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || !token || !clubId) return;
    setLoadError(null);
    api.adminGetPlatformFees(clubId, month, token)
      .then(setData)
      .catch((err) => {
        setData(null);
        // Un STAFF qui deep-link ici reçoit 403 (route ADMIN) : message clair, jamais de « Chargement… » infini.
        setLoadError((err as Error).message === 'FORBIDDEN'
          ? 'Cette page est réservée aux administrateurs du club.'
          : 'Impossible de charger le relevé. Rechargez la page.');
      });
  }, [ready, token, clubId, month]);

  const [downloading, setDownloading] = useState(false);
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  async function downloadInvoice() {
    if (!token || !clubId || !data) return;
    setDownloading(true); setInvoiceError(null);
    try {
      const blob = await api.adminPlatformFeeInvoice(clubId, data.month, token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `facture-palova-${data.month}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setInvoiceError('Impossible de télécharger la facture. Réessayez.');
    } finally {
      setDownloading(false);
    }
  }

  const card: CSSProperties = {
    background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, padding: '18px 20px', marginBottom: 16,
  };
  const text: CSSProperties = { fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute };

  if (loadError) return <div style={{ color: th.textMute, fontFamily: th.fontUI }}>{loadError}</div>;
  if (!data) return <div style={{ color: th.textFaint, fontFamily: th.fontUI }}>Chargement…</div>;

  const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div style={{ maxWidth: 760 }}>
      <AdminPageHeader><h1 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 30, color: th.text, margin: '0 0 4px' }}>
        Frais Palova
      </h1></AdminPageHeader>
      <p style={{ ...text, margin: '0 0 20px' }}>
        {SELF_HOSTED ? 'Aucun frais de réservation en ligne ne s’ajoute sur cette installation.' : <>
        Palova est gratuit pour votre club. Quand un joueur paie en ligne, il règle votre prix
        plus 0,10 € de frais de réservation en ligne par place : vous recevez toujours 100 % de
        votre prix. Les paiements au comptoir n&apos;ont aucun frais.
        </>}
      </p>

      <section style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>
            {monthLabel(data.month)}
          </div>
          {data.months.length > 1 && (
            <label style={text}>
              Mois{' '}
              <select value={data.month} onChange={(e) => setMonth(e.target.value)}
                style={{ fontFamily: th.fontUI, fontSize: 13.5, padding: '4px 6px', borderRadius: 8 }}>
                {[data.month, ...data.months.map((m) => m.month).filter((m) => m !== data.month)]
                  .sort().reverse()
                  .map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
              </select>
            </label>
          )}
        </div>
        <div style={{ fontFamily: th.fontDisplay, fontSize: 28, fontWeight: 700, color: th.text, marginTop: 10 }}>
          {formatCentsEur(data.totalCents)}
        </div>
        <div style={{ ...text, marginTop: 2 }}>
          {data.count === 0
            ? 'Aucun frais ce mois-ci.'
            : `${data.count} paiement${data.count > 1 ? 's' : ''} en ligne concerné${data.count > 1 ? 's' : ''}`}
        </div>
        {data.invoice?.available ? (
          <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" onClick={downloadInvoice} disabled={downloading}
              style={{
                padding: '8px 14px', borderRadius: 10, border: `1px solid ${th.line}`, background: th.bgElev,
                color: th.text, fontFamily: th.fontUI, fontWeight: 600, fontSize: 13.5, cursor: 'pointer',
              }}>
              {downloading ? 'Préparation…' : 'Télécharger la facture (PDF)'}
            </button>
            {data.invoice.number && <span style={{ ...text, fontSize: 12 }}>N° {data.invoice.number}</span>}
            {invoiceError && <span style={{ ...text, color: th.danger }}>{invoiceError}</span>}
          </div>
        ) : data.totalCents > 0 && (
          <div style={{ ...text, fontSize: 12, marginTop: 10 }}>La facture du mois sera disponible le 1er du mois prochain.</div>
        )}
      </section>

      {data.lines.length > 0 && (
        <section style={card}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: th.fontUI, fontSize: 13.5, color: th.text }}>
            <thead>
              <tr style={{ color: th.textMute, textAlign: 'left' }}>
                <th style={{ padding: '6px 4px', fontWeight: 600 }}>Date</th>
                <th style={{ padding: '6px 4px', fontWeight: 600 }}>Reçu</th>
                <th style={{ padding: '6px 4px', fontWeight: 600, textAlign: 'right' }}>Votre prix</th>
                <th style={{ padding: '6px 4px', fontWeight: 600, textAlign: 'right' }}>Frais Palova</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.paymentId} style={{ borderTop: `1px solid ${th.line}` }}>
                  <td style={{ padding: '6px 4px' }}>{dateFmt.format(new Date(l.createdAt))}</td>
                  <td style={{ padding: '6px 4px' }}>{l.receiptNo ?? '—'}</td>
                  <td style={{ padding: '6px 4px', textAlign: 'right' }}>
                    {l.refunded ? (
                      <span title="Le joueur a annulé lui-même : vous lui avez rendu votre prix, les frais de réservation en ligne restent acquis.">
                        <s style={{ color: th.textFaint }}>{l.clubAmount.replace('.', ',')} €</s>{' '}
                        <span style={{ fontSize: 12, color: th.textMute }}>remboursé</span>
                      </span>
                    ) : <>{l.clubAmount.replace('.', ',')} €</>}
                  </td>
                  <td style={{ padding: '6px 4px', textAlign: 'right' }}>{formatCentsEur(l.feeCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <p style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, margin: '4px 2px 0' }}>
        Frais retenus directement par Stripe sur chaque paiement en ligne. {data.vatNotice}.
      </p>
    </div>
  );
}

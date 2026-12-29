'use client';
import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { saleNatureLabel, SALE_NATURES } from '@/lib/caisse/saleNature';
import { useSettingsStyles } from './shared';
import { humanError } from '@/lib/errors';

/**
 * Les taux de TVA du club, réglés nature par nature.
 *
 * ⚠️ Cette carte a son PROPRE enregistrement, hors du brouillon différé de la page : les taux
 * ne vivent pas sur `Club` mais dans une table versionnée (`ClubVatRate`). Les faire transiter
 * par `buildUpdateBody` demanderait au PATCH du club d'écrire dans une autre table, et
 * `isDirty` clignoterait sur des valeurs qu'il ne sait pas comparer.
 *
 * ⚠️ Un taux non renseigné n'est PAS zéro : le champ reste vide, et l'export écrit « non
 * renseigné » sur ces lignes. Un club exonéré saisit 0 — c'est une décision, pas un trou.
 *
 * ⚠️ Les prix de Palova sont TTC : ce taux sert à DÉDUIRE la taxe du montant encaissé, jamais
 * à l'ajouter. Le dire à l'écran, parce que le gérant ne peut pas le deviner.
 */
export function VatRatesCard({ enabled, onToggle }: { enabled: boolean; onToggle: (v: boolean) => void }) {
  const { th, card, h2, hint, field } = useSettingsStyles();
  const { token } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;

  const [rates, setRates] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    try {
      const { rates: rows } = await api.adminVatRates(clubId, token);
      const next: Record<string, string> = {};
      for (const r of rows) next[r.nature] = String(r.rate).replace('.', ',');
      setRates(next);
    } catch { /* pas de taux lisible : les champs restent vides, jamais un 0 inventé */ }
    finally { setLoaded(true); }
  }, [token, clubId]);

  useEffect(() => { if (enabled && !loaded) load(); }, [enabled, loaded, load]);

  const save = async () => {
    if (!token || !clubId) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      // Un champ vide n'est PAS envoyé : il veut dire « je n'ai pas réglé », pas « 0 % ».
      const body = SALE_NATURES
        .filter((n) => (rates[n] ?? '').trim() !== '')
        .map((n) => ({ nature: n, rate: Number((rates[n] ?? '').replace(',', '.')) }))
        .filter((r) => Number.isFinite(r.rate));
      const { rates: rows } = await api.adminSetVatRates(clubId, body, token);
      const next: Record<string, string> = {};
      for (const r of rows) next[r.nature] = String(r.rate).replace('.', ',');
      setRates(next);
      setMessage('Taux enregistrés.');
    } catch (e) { setError(humanError(e)); }
    finally { setSaving(false); }
  };

  return (
    <div style={card}>
      <h2 style={h2}>TVA</h2>
      <p style={hint}>
        Les prix affichés aux joueurs sont <strong>toutes taxes comprises</strong> : le taux sert
        à <strong>déduire</strong> la TVA du montant encaissé, jamais à l’ajouter. Il apparaît
        dans l’export comptable de la page <strong>Comptabilité</strong>.
      </p>

      {/* Le filet ne sépare que s'il y a quelque chose en dessous : TVA décochée, il traçait une
          ligne au-dessus du vide (vu en capture). */}
      <div style={enabled
        ? { paddingBottom: 16, marginBottom: 16, borderBottom: `1px solid ${th.line}` }
        : undefined}
      >
        <SwitchRow
          checked={enabled}
          onChange={onToggle}
          title="Mon club facture avec TVA"
          description="Décoché, aucune TVA n’apparaît nulle part — c’est le cas des associations non assujetties, et c’est le réglage par défaut."
        />
      </div>

      {enabled && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {SALE_NATURES.map((n) => (
              <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text, flex: '1 1 180px' }}>
                  {saleNatureLabel(n)}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={rates[n] ?? ''}
                  aria-label={`Taux de TVA — ${saleNatureLabel(n)}`}
                  placeholder="non renseigné"
                  onChange={(e) => setRates({ ...rates, [n]: e.target.value })}
                  style={{ ...field, width: 140, flex: '0 0 auto' }}
                />
                <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, width: 16 }}>%</span>
              </div>
            ))}
          </div>

          <p style={{ ...hint, marginTop: 14 }}>
            Laissé vide, le taux n’est pas deviné : l’export écrit « non renseigné » sur ces
            lignes, pour que vous les repériez. Un club exonéré saisit <strong>0</strong>.
            {/* ⚠️ Le versionnement est expliqué, parce qu'il est contre-intuitif : le club
                s'attend à ce qu'un taux corrigé change tout, et c'est justement ce qu'on
                empêche pour ne pas réécrire un export déjà remis au comptable. */}
            {' '}Un taux modifié s’applique à partir d’aujourd’hui : les mois déjà exportés
            gardent le taux qui était en vigueur.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14, flexWrap: 'wrap' }}>
            <button
              type="button" onClick={save} disabled={saving}
              style={{
                height: 44, padding: '0 18px', border: 'none', borderRadius: 12,
                background: th.accent, color: th.onAccent, cursor: saving ? 'default' : 'pointer',
                opacity: saving ? 0.6 : 1, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600,
              }}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer les taux'}
            </button>
            {message && <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.settled }}>{message}</span>}
            {error && <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.danger }}>{error}</span>}
          </div>
        </>
      )}
    </div>
  );
}

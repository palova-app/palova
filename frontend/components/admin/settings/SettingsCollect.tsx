'use client';
import { useState } from 'react';
import { QUICK_METHODS, QUICK_METHOD_LABEL } from '@/lib/caisse/caisse';
import type { PaymentMethod } from '@/lib/api';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { Icon } from '@/components/ui/Icon';
import { SettingsTabProps, useSettingsStyles } from './shared';
import { VatRatesCard } from './VatRatesCard';

/** Miroir des bornes serveur (`normalizeCustomPaymentMethods`) — le serveur reste juge. */
const MAX_CUSTOM = 6;
const MAX_CUSTOM_LEN = 24;

/** Clé de comparaison d'un moyen nommé : casse et accents ignorés (miroir serveur). */
const foldKey = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export function SettingsCollect({ club, set }: SettingsTabProps) {
  const { th, card, h2, hint, field } = useSettingsStyles();
  const [draft, setDraft] = useState('');
  const custom = club.customPaymentMethods ?? [];

  const label = draft.trim().replace(/\s+/g, ' ').slice(0, MAX_CUSTOM_LEN);
  const duplicate = !!label && custom.some((c) => foldKey(c) === foldKey(label));
  const full = custom.length >= MAX_CUSTOM;
  const canAdd = !!label && !duplicate && !full;

  const add = () => {
    if (!canAdd) return;
    set('customPaymentMethods', [...custom, label]);
    setDraft('');
  };

  return (
    <>
      <div style={card}>
        <h2 style={h2}>Moyens d&apos;encaissement</h2>
        <p style={hint}>
          Les boutons proposés au comptoir — page <strong>Caisse</strong> et caisse du <strong>Planning</strong>.
          Cette liste est la liste complète : ce qui n&apos;y figure pas ne s&apos;encaisse pas.
        </p>

        <div style={{ paddingBottom: 16, marginBottom: 16, borderBottom: `1px solid ${th.line}` }}>
          <SwitchRow
            checked={!!club.payAtClubOnly}
            onChange={(v) => set('payAtClubOnly', v)}
            title="Paiement au club — encaissement en un clic"
            description="À l’encaissement, un seul bouton « Encaissé » au lieu du choix du moyen. Le paiement est enregistré (il compte dans le chiffre d’affaires) sous le libellé neutre « Au club ». Les moyens ci-dessous sont alors masqués."
          />
        </div>

        {!club.payAtClubOnly && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {QUICK_METHODS.map((m) => {
                const checked = (club.quickPaymentMethods ?? []).includes(m);
                return (
                  <label key={m} style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...(club.quickPaymentMethods ?? []), m]
                          : (club.quickPaymentMethods ?? []).filter((x) => x !== m);
                        set('quickPaymentMethods', QUICK_METHODS.filter((x) => next.includes(x)) as PaymentMethod[]);
                      }}
                      style={{ width: 18, height: 18, accentColor: th.accent, cursor: 'pointer' }} />
                    <span style={{ fontFamily: th.fontUI, fontSize: 15, color: th.text }}>{QUICK_METHOD_LABEL[m]}</span>
                  </label>
                );
              })}
            </div>

            {/* Tout décocher n'affiche pas une caisse vide : le repli (CB, Ticket CE, Espèces)
                reprend la main. Le dire ici, sinon l'admin voit 3 boutons qu'il n'a pas cochés. */}
            {(club.quickPaymentMethods ?? []).length === 0 && custom.length === 0 && (
              <p style={{ ...hint, marginTop: 14, marginBottom: 0 }}>
                Aucun moyen coché : la caisse propose CB, Ticket CE et Espèces par défaut.
              </p>
            )}

            {/* ── Moyens propres au club ─────────────────────────────────────────── */}
            <div style={{ marginTop: 22, paddingTop: 18, borderTop: `1px solid ${th.line}` }}>
              <h3 style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text, margin: '0 0 6px' }}>
                Vos moyens à vous
              </h3>
              <p style={{ ...hint, marginBottom: 12 }}>
                Vous encaissez autrement ? Nommez-le (« Chèque vacances », « Carte cadeau »…), il devient
                un bouton du comptoir comme les autres. {MAX_CUSTOM} au maximum.
              </p>

              {custom.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                  {custom.map((c) => (
                    <div key={c} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 11, background: th.surface2 }}>
                      <Icon name="euro" size={15} color={th.accentInk} />
                      <span style={{ flex: 1, fontFamily: th.fontUI, fontSize: 14.5, color: th.text }}>{c}</span>
                      <button type="button" aria-label={`Retirer ${c}`}
                        onClick={() => set('customPaymentMethods', custom.filter((x) => x !== c))}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textFaint, fontSize: 18, lineHeight: 1, padding: '0 2px' }}>×</button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <input type="text" value={draft} maxLength={MAX_CUSTOM_LEN} disabled={full}
                  aria-label="Nom du moyen d'encaissement"
                  placeholder={full ? `${MAX_CUSTOM} moyens au maximum` : 'Ex. Chèque vacances'}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
                  style={{ ...field, flex: '1 1 200px', width: 'auto', opacity: full ? 0.5 : 1 }} />
                <button type="button" onClick={add} disabled={!canAdd}
                  style={{ height: 48, padding: '0 18px', border: 'none', borderRadius: 12, background: th.accent, color: th.onAccent,
                    cursor: canAdd ? 'pointer' : 'default', opacity: canAdd ? 1 : 0.45, fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600 }}>
                  Ajouter
                </button>
              </div>
              {duplicate && (
                <p style={{ ...hint, marginTop: 8, marginBottom: 0 }}>« {label} » est déjà dans la liste.</p>
              )}
            </div>
          </>
        )}
      </div>

      {/* Pré-inscriptions : l'email au club est EN OPTION (éteint par défaut) — un club actif
          recevrait sinon une rafale ; la cloche et la ligne « À traiter » suffisent souvent. */}
      <div style={card}>
        <h2 style={h2}>Pré-inscriptions</h2>
        <p style={hint}>Les demandes des joueurs sur vos offres « sur pré-inscription » arrivent dans la cloche et sur votre tableau de bord.</p>
        <SwitchRow
          checked={!!club.preRegistrationEmail}
          onChange={(v) => set('preRegistrationEmail', v)}
          title="Recevoir aussi un email à chaque nouvelle demande"
          description={(club.contactEmail || club.legalEmail)
            ? `Envoyé à ${club.contactEmail || club.legalEmail}.`
            : 'Aucune adresse email n’est renseignée pour le club : ajoutez-la dans Page club pour recevoir ces emails.'}
        />
      </div>

      {/* ⚠️ L'interrupteur passe par le brouillon différé de la page (`set`), les TAUX ont leur
          propre enregistrement : ils vivent dans une table versionnée, pas sur `Club`. */}
      <VatRatesCard enabled={!!club.vatEnabled} onToggle={(v) => set('vatEnabled', v)} />

      {/* ⚠️ NE PAS MASQUER : « Paiement en ligne » (/admin/payments) a été retirée de la NAVIGATION
          le 2026-07-13 puis REMISE le 2026-08-04 (gérant uniquement). Ce lien en est le second
          accès — le masquer avait rendu la configuration Stripe inatteignable. */}
      <div style={card}>
        <h2 style={h2}>Paiement en ligne</h2>
        <p style={hint}>La connexion Stripe et les réglages de paiement CB ont leur page dédiée.</p>
        <a href="/admin/payments" style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.accentInk }}>
          Gérer le paiement en ligne →
        </a>
      </div>
    </>
  );
}

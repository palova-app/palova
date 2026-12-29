'use client';
import { useEffect, useRef, useState, CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { assetUrl, BillingMode, CreatePackageTemplateBody, CreateSubscriptionPlanBody, PackageKind, PackageTemplate, SubscriptionBenefit, SubscriptionPlan } from '@/lib/api';
import { offerTint, sportOfferTint } from '@/lib/admin/adminOffers';
import { HERO_GRADIENT, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { OfferPreviewCard, OfferPreview } from '@/components/admin/offers/OfferPreviewCard';
import { DialogShell } from '@/components/ui/DialogShell';
import { DateField } from '@/components/ui/DateField';
import { SwitchRow } from '@/components/ui/SwitchRow';

type StudioKind = 'PLAN' | 'ENTRIES' | 'WALLET';

/** Brouillon émis au submit ; la page fait create OU update selon `editing`. */
export type OfferStudioResult =
  | { kind: 'plan'; body: CreateSubscriptionPlanBody; imageFile: File | null; removeImage: boolean }
  | { kind: 'package'; body: CreatePackageTemplateBody; imageFile: File | null; removeImage: boolean };

export interface OfferStudioProps {
  open: boolean;
  editing?: { kind: 'plan'; plan: SubscriptionPlan } | { kind: 'package'; tpl: PackageTemplate };
  /** Les sports du club, nommés. */
  sportOptions: Array<{ key: string; name: string }>;
  multiSport: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (result: OfferStudioResult) => void;
}

const euro = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;

/** ISO → valeur d'un <input type="date"> ; chaîne vide si absent. */
const toDayInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
/** Valeur d'un <input type="date"> → ISO minuit UTC, ou null si vide. */
const fromDayInput = (day: string) => (day ? new Date(`${day}T00:00:00.000Z`).toISOString() : null);

/**
 * La saison contient-elle un nombre ENTIER de périodes ? (tolérance de 2 jours)
 *
 * Sur une offre reconduite, une saison mal découpée fait déborder la dernière échéance
 * au-delà de la date de fin : le joueur paierait une période pleine pour quelques jours.
 * On le signale au club plutôt que d'inventer un calcul de reliquat.
 */
function isWholePeriods(startDay: string, endDay: string, periodMonths: number): boolean {
  if (!startDay || !endDay || periodMonths < 1) return true;
  const start = new Date(`${startDay}T00:00:00.000Z`);
  const end = new Date(`${endDay}T00:00:00.000Z`);
  const probe = new Date(start.getTime());
  for (let i = 0; i < 240 && probe < end; i++) {
    probe.setMonth(probe.getMonth() + periodMonths);
    if (Math.abs(probe.getTime() - end.getTime()) <= 2 * 86_400_000) return true;
  }
  return false;
}

export function OfferStudio(props: OfferStudioProps) {
  const { th } = useTheme();
  const { open, editing, sportOptions, multiSport, busy, error, onClose, onSubmit } = props;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const initialKind: StudioKind = editing ? (editing.kind === 'plan' ? 'PLAN' : editing.tpl.kind) : 'PLAN';
  const [kind, setKind] = useState<StudioKind>(initialKind);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sports, setSports] = useState<string[]>(() => sportOptions.slice(0, 1).map((o) => o.key));
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [previewFileUrl, setPreviewFileUrl] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [price, setPrice] = useState('');
  const [billingMode, setBillingMode] = useState<BillingMode>('ONE_OFF');
  const [periodMonths, setPeriodMonths] = useState('12');
  const [commitment, setCommitment] = useState('0');
  const [useFixedDates, setUseFixedDates] = useState(false);
  const [fixedStart, setFixedStart] = useState('');
  const [fixedEnd, setFixedEnd] = useState('');
  const [prorate, setProrate] = useState(true);
  const [saleOpens, setSaleOpens] = useState('');
  const [saleCloses, setSaleCloses] = useState('');
  const [offPeak, setOffPeak] = useState(false);
  const [benefit, setBenefit] = useState<SubscriptionBenefit>('INCLUDED');
  const [discount, setDiscount] = useState('50');
  const [dailyCap, setDailyCap] = useState('');
  const [weeklyCap, setWeeklyCap] = useState('');
  const [entries, setEntries] = useState('10');
  const [walletAmount, setWalletAmount] = useState('');
  const [validity, setValidity] = useState('');
  const [preReg, setPreReg] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing?.kind === 'plan') {
      const p = editing.plan;
      setKind('PLAN'); setName(p.name); setDescription(p.description ?? ''); setSports(p.sportKeys);
      setPrice(String(Number(p.periodPrice)));
      setBillingMode(p.billingMode); setPeriodMonths(String(p.periodMonths)); setCommitment(String(p.commitmentMonths));
      setUseFixedDates(!!(p.fixedStartAt && p.fixedEndAt));
      setFixedStart(toDayInput(p.fixedStartAt)); setFixedEnd(toDayInput(p.fixedEndAt));
      setProrate(p.prorateSeason !== false);
      setSaleOpens(toDayInput(p.saleOpensAt)); setSaleCloses(toDayInput(p.saleClosesAt));
      setOffPeak(p.offPeakOnly); setBenefit(p.benefit); setDiscount(String(p.discountPercent ?? 50));
      setDailyCap(p.dailyCap != null ? String(p.dailyCap) : ''); setWeeklyCap(p.weeklyCap != null ? String(p.weeklyCap) : '');
      setPreReg(!!p.preRegistration);
    } else if (editing?.kind === 'package') {
      const t = editing.tpl;
      setKind(t.kind); setName(t.name); setDescription(t.description ?? ''); setSports(t.sportKeys);
      setPrice(String(Number(t.price))); setEntries(String(t.entriesCount ?? 10));
      setWalletAmount(t.walletAmount != null ? String(Number(t.walletAmount)) : '');
      setValidity(t.validityDays != null ? String(t.validityDays) : '');
      setPreReg(!!t.preRegistration);
    } else {
      setKind('PLAN'); setName(''); setDescription(''); setSports(sportOptions.slice(0, 1).map((o) => o.key));
      setPrice(''); setBillingMode('ONE_OFF'); setPeriodMonths('12'); setCommitment('0');
      setUseFixedDates(false); setFixedStart(''); setFixedEnd(''); setProrate(true); setSaleOpens(''); setSaleCloses('');
      setOffPeak(false); setBenefit('INCLUDED'); setDiscount('50');
      setDailyCap(''); setWeeklyCap(''); setEntries('10'); setWalletAmount(''); setValidity('');
      setPreReg(false);
    }
    setPendingFile(null); setRemoveImage(false); setShowAdvanced(false);
    if (fileRef.current) fileRef.current.value = '';
  }, [open, editing]);

  useEffect(() => {
    if (!pendingFile || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') { setPreviewFileUrl(null); return; }
    const url = URL.createObjectURL(pendingFile);
    setPreviewFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile]);

  if (!open) return null;

  const existingImageUrl = editing?.kind === 'plan' ? editing.plan.imageUrl : editing?.kind === 'package' ? editing.tpl.imageUrl : null;
  const shownImageUrl = previewFileUrl ?? (!removeImage && existingImageUrl ? assetUrl(existingImageUrl) : null);
  const toggleSport = (k: string) => setSports((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  const typeTint = offerTint(kind === 'PLAN' ? 'SUBSCRIPTION' : kind);
  const sportTint = multiSport ? sportOfferTint(sports) : typeTint;
  const priceNum = Number(price) || 0;
  const kindLabel = kind === 'PLAN' ? 'Abonnement' : kind === 'ENTRIES' ? 'Carnet' : 'Porte-monnaie';
  const sportName = (k: string) => sportOptions.find((o) => o.key === k)?.name ?? k;
  const sportsLine = sports.length > 0 ? sports.map(sportName).join(', ') : 'Tous sports';
  const monthsNum = Number(periodMonths) || 1;
  const commitNum = billingMode === 'RECURRING' ? Number(commitment) || 0 : 0;
  // Une pré-inscription se paie AU COMPTOIR : impossible sur un plan reconduit, qui ne se vend
  // qu'en ligne (le serveur le refuse aussi, VALIDATION_ERROR).
  const preRegBlocked = kind === 'PLAN' && billingMode === 'RECURRING';
  const preRegOn = preReg && !preRegBlocked;
  const seasonMisaligned = billingMode === 'RECURRING' && useFixedDates
    && !!fixedStart && !!fixedEnd && !isWholePeriods(fixedStart, fixedEnd, monthsNum);
  const lines = kind === 'PLAN'
    ? [
        sportsLine,
        offPeak ? 'Heures creuses' : 'Toutes heures',
        benefit === 'INCLUDED' ? 'Inclus' : `−${Number(discount) || 0} %`,
        billingMode === 'RECURRING'
          ? `Reconduit${commitNum > 0 ? ` · engagement ${commitNum} mois` : ''}`
          : useFixedDates ? 'Saison' : `${monthsNum} mois`,
      ]
    : kind === 'ENTRIES'
      ? [sportsLine, `${Number(entries) || 0} entrées`, validity ? `Valable ${validity} j` : 'Sans expiration']
      : [sportsLine, `${euro(Number(walletAmount) || 0)} crédités`, validity ? `Valable ${validity} j` : 'Sans expiration'];
  const preview: OfferPreview = {
    kindLabel, sportTint, typeTint, name, description,
    price: euro(priceNum),
    // Le prix est celui d'une PÉRIODE : ne dire « /mois » que si la période fait un mois.
    priceSuffix: kind === 'PLAN' ? (monthsNum === 1 ? '/mois' : `/${monthsNum} mois`) : null,
    lines, ctaLabel: preRegOn ? 'Demander l’inscription' : `Souscrire · ${euro(priceNum)}`,
    imageUrl: shownImageUrl,
  };

  const handleSubmit = () => {
    if (kind === 'PLAN') {
      const body: CreateSubscriptionPlanBody = {
        name: name.trim(), description: description.trim() || null, sportKeys: sports,
        billingMode, periodPrice: priceNum, periodMonths: monthsNum, commitmentMonths: commitNum,
        fixedStartAt: useFixedDates ? fromDayInput(fixedStart) : null,
        fixedEndAt: useFixedDates ? fromDayInput(fixedEnd) : null,
        prorateSeason: prorate,
        saleOpensAt: fromDayInput(saleOpens), saleClosesAt: fromDayInput(saleCloses),
        offPeakOnly: offPeak,
        benefit, discountPercent: benefit === 'DISCOUNT' ? Number(discount) || null : null,
        dailyCap: dailyCap ? Number(dailyCap) : null, weeklyCap: weeklyCap ? Number(weeklyCap) : null,
        preRegistration: preRegOn,
      };
      onSubmit({ kind: 'plan', body, imageFile: pendingFile, removeImage });
    } else {
      const body: CreatePackageTemplateBody = {
        kind: kind as PackageKind, name: name.trim(), description: description.trim() || null, price: priceNum,
        entriesCount: kind === 'ENTRIES' ? Number(entries) : undefined,
        walletAmount: kind === 'WALLET' ? Number(walletAmount) : undefined,
        validityDays: validity ? Number(validity) : null, sportKeys: sports,
        preRegistration: preRegOn,
      };
      onSubmit({ kind: 'package', body, imageFile: pendingFile, removeImage });
    }
  };

  const label: CSSProperties = { fontSize: 12, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 };
  const input: CSSProperties = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 };
  const chip = (active: boolean): CSSProperties => ({
    border: `1.5px solid ${active ? th.accent : th.line}`, background: active ? th.surface2 : 'transparent',
    color: th.text, borderRadius: 999, padding: '6px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
  });
  const seg = (active: boolean): CSSProperties => ({
    border: 'none', background: active ? th.accent : 'transparent', color: active ? th.onAccent : th.text,
    borderRadius: 999, padding: '6px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
  });
  const submitLabel = editing ? 'Enregistrer' : 'Mettre en vente';

  const KIND_CHIPS: { k: StudioKind; label: string }[] = [
    { k: 'PLAN', label: '⚡ Abonnement' }, { k: 'ENTRIES', label: '🎟 Carnet' }, { k: 'WALLET', label: '💰 Porte-monnaie' },
  ];

  return (
    <DialogShell
      title={editing ? 'Modifier l’offre' : 'Nouvelle offre'}
      width={860}
      error={error}
      onClose={onClose}
      footer={(requestClose) => <>
        <button type="button" disabled={busy} onClick={handleSubmit}
          style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '10px 20px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 800 }}>
          {busy ? '…' : submitLabel}
        </button>
        <button type="button" disabled={busy} onClick={requestClose} style={{ border: 'none', background: 'transparent', color: th.textMute, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 700 }}>Annuler</button>
      </>}
    >
      <div className="pl-create-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div>
              <div style={{ ...label, marginBottom: 6 }}>Type</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {KIND_CHIPS.filter((c) => !editing || c.k === kind).map((c) => (
                  <button key={c.k} type="button" disabled={!!editing} onClick={() => setKind(c.k)} style={chip(kind === c.k)}>{c.label}</button>
                ))}
              </div>
            </div>

            <label style={label}>Nom
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Padel illimité" style={input} />
            </label>

            <div>
              <div style={{ ...label, marginBottom: 6 }}>Sports</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {sportOptions.map((o) => (
                  <button key={o.key} type="button" onClick={() => toggleSport(o.key)} style={chip(sports.includes(o.key))}>{o.name}</button>
                ))}
              </div>
            </div>

            {kind === 'PLAN' ? (
              <>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <label style={{ ...label, flex: 1, minWidth: 110 }}>Prix de la période €
                    <input aria-label="Prix" type="number" min={0} step="1" value={price} onChange={(e) => setPrice(e.target.value)} style={input} />
                  </label>
                  <label style={{ ...label, flex: 1, minWidth: 110 }}>Durée (mois)
                    <input aria-label="Durée" type="number" min={1} step="1" value={periodMonths} onChange={(e) => setPeriodMonths(e.target.value)} style={input} />
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" role="switch" aria-checked={billingMode === 'RECURRING'} aria-label="Reconduction automatique"
                    onClick={() => setBillingMode((m) => (m === 'RECURRING' ? 'ONE_OFF' : 'RECURRING'))}
                    style={chip(billingMode === 'RECURRING')}>🔁 Reconduction automatique</button>
                  <button type="button" role="switch" aria-checked={useFixedDates} aria-label="Dates fixes"
                    onClick={() => setUseFixedDates((v) => !v)} style={chip(useFixedDates)}>📅 Dates fixes</button>
                </div>

                {billingMode === 'RECURRING' && (
                  <>
                    <div style={{ fontSize: 12, color: th.textMute }}>
                      Prélèvement automatique par carte tous les {monthsNum} mois. Souscription en ligne
                      uniquement — cette offre n’apparaîtra pas en caisse.
                    </div>
                    <label style={label}>Engagement (mois, 0 = sans)
                      <input aria-label="Engagement" type="number" min={0} step="1" value={commitment}
                        onChange={(e) => setCommitment(e.target.value)} style={{ ...input, width: 120 }} />
                    </label>
                  </>
                )}

                {useFixedDates && (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <label style={{ ...label, flex: 1, minWidth: 140 }}>Début
                      <DateField ariaLabel="Début" value={fixedStart} onChange={setFixedStart} width="100%" />
                    </label>
                    <label style={{ ...label, flex: 1, minWidth: 140 }}>Fin
                      <DateField ariaLabel="Fin" value={fixedEnd} onChange={setFixedEnd} width="100%" />
                    </label>
                  </div>
                )}
                {useFixedDates && billingMode === 'ONE_OFF' && (
                  <SwitchRow
                    checked={!prorate}
                    onChange={(v) => setProrate(!v)}
                    title="Prix plein même en cours de saison"
                    description={prorate
                      ? 'Désactivé : achetée en cours de saison, l’offre est facturée au prorata du temps restant.'
                      : 'Activé : l’offre coûte le même prix quelle que soit la date d’achat.'}
                  />
                )}
                {seasonMisaligned && (
                  <div style={{ fontSize: 12, color: ACCENTS.coral }}>
                    Cette saison ne contient pas un nombre entier de périodes : la dernière échéance
                    débordera de la date de fin. Ajustez les dates ou la durée.
                  </div>
                )}
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ ...label, marginBottom: 6 }}>Créneaux</div>
                    <div style={{ display: 'inline-flex', border: `1px solid ${th.line}`, borderRadius: 999, overflow: 'hidden' }}>
                      <button type="button" onClick={() => setOffPeak(false)} style={seg(!offPeak)}>Toutes heures</button>
                      <button type="button" onClick={() => setOffPeak(true)} style={seg(offPeak)}>Heures creuses</button>
                    </div>
                  </div>
                  <div>
                    <div style={{ ...label, marginBottom: 6 }}>Avantage</div>
                    <div style={{ display: 'inline-flex', border: `1px solid ${th.line}`, borderRadius: 999, overflow: 'hidden' }}>
                      <button type="button" onClick={() => setBenefit('INCLUDED')} style={seg(benefit === 'INCLUDED')}>Inclus</button>
                      <button type="button" onClick={() => setBenefit('DISCOUNT')} style={seg(benefit === 'DISCOUNT')}>Remise %</button>
                    </div>
                  </div>
                  {benefit === 'DISCOUNT' && (
                    <label style={label}>Remise %
                      <input type="number" min={1} max={100} step="1" value={discount} onChange={(e) => setDiscount(e.target.value)} style={{ ...input, width: 90 }} />
                    </label>
                  )}
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ ...label, flex: 1, minWidth: 110 }}>Prix de vente €
                  <input type="number" min={0} step="0.5" value={price} onChange={(e) => setPrice(e.target.value)} style={input} />
                </label>
                {kind === 'ENTRIES' ? (
                  <label style={{ ...label, flex: 1, minWidth: 110 }}>Entrées
                    <input type="number" min={1} step="1" value={entries} onChange={(e) => setEntries(e.target.value)} style={input} />
                  </label>
                ) : (
                  <label style={{ ...label, flex: 1, minWidth: 110 }}>Montant crédité €
                    <input type="number" min={0} step="0.5" value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)} style={input} />
                  </label>
                )}
              </div>
            )}

            <label style={label}>Description (affichée aux joueurs)
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
                placeholder="Ex. Réservez sans compter, toute l'année…" style={{ ...input, resize: 'vertical', lineHeight: 1.5 }} />
            </label>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }}
                onChange={(e) => { const f = e.target.files?.[0] ?? null; setPendingFile(f); if (f) setRemoveImage(false); }} />
              <button type="button" onClick={() => fileRef.current?.click()} style={{ ...chip(false), display: 'inline-flex', gap: 6 }}>
                🖼 {shownImageUrl ? "Changer l'affiche" : 'Ajouter une affiche'}
              </button>
              {shownImageUrl && (
                <button type="button" onClick={() => { setPendingFile(null); setRemoveImage(true); if (fileRef.current) fileRef.current.value = ''; }} style={{ ...chip(false), color: ACCENTS.coral }}>
                  Retirer l'affiche
                </button>
              )}
            </div>

            <SwitchRow
              checked={preRegOn}
              onChange={setPreReg}
              disabled={preRegBlocked}
              title="Sur pré-inscription"
              description={preRegBlocked
                ? 'Indisponible sur une offre reconduite : elle se paie en ligne, la pré-inscription se paie au club.'
                : 'Le joueur envoie une demande sans payer. Vous l’acceptez ou la refusez, puis il règle au club.'}
            />

            <button type="button" onClick={() => setShowAdvanced((v) => !v)} style={{ border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, alignSelf: 'flex-start', padding: 0 }}>
              Réglages avancés {showAdvanced ? '▴' : '▾'}
            </button>
            {showAdvanced && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {kind === 'PLAN' ? (
                  <>
                    <label style={label}>Plafond / jour
                      <input type="number" min={1} step="1" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} placeholder="∞" style={{ ...input, width: 100 }} />
                    </label>
                    <label style={label}>Plafond / sem.
                      <input type="number" min={1} step="1" value={weeklyCap} onChange={(e) => setWeeklyCap(e.target.value)} placeholder="∞" style={{ ...input, width: 100 }} />
                    </label>
                    {/* Fenêtre de commercialisation : distincte de l'interrupteur actif/inactif,
                        elle évite au club de penser à ouvrir puis fermer la vente à la main. */}
                    <label style={label}>En vente à partir du
                      <DateField ariaLabel="En vente à partir du" value={saleOpens} onChange={setSaleOpens} width={180} />
                    </label>
                    <label style={label}>Plus en vente le
                      <DateField ariaLabel="Plus en vente le" value={saleCloses} onChange={setSaleCloses} width={180} />
                    </label>
                  </>
                ) : (
                  <label style={label}>Validité (jours, vide = sans)
                    <input type="number" min={1} step="1" value={validity} onChange={(e) => setValidity(e.target.value)} style={{ ...input, width: 150 }} />
                  </label>
                )}
              </div>
            )}
        </div>

        <div className="pl-create-recap" style={{ background: HERO_GRADIENT, borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: HERO_INK_MUTED }}>Ce que verront vos joueurs</div>
          <OfferPreviewCard preview={preview} />
          <div style={{ fontFamily: th.fontUI, fontSize: 11, color: HERO_INK_MUTED, textAlign: 'center' }}>Mise à jour en direct ✨</div>
        </div>
      </div>
    </DialogShell>
  );
}

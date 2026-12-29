'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useState, useEffect, useCallback } from 'react';
import { api, MonthlySummary, AccountingCommitments } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { isClubAdmin, useAdminRole } from '@/lib/admin/adminRole';
import { ACCENTS, adminH1, dangerBanner, moneyStyle, tintInk } from '@/lib/theme/theme';
import {
  monthLabel, monthRange, methodLabel, fmtAmount,
  splitMethodFamilies, dailyAverageCents, dayLabel,
} from '@/lib/caisse/accounting';
import { saleNatureLabel, saleNatureTint } from '@/lib/caisse/saleNature';
import { fmtEuros, toCents } from '@/lib/caisse/caisse';
import { humanError } from '@/lib/errors';
import { Icon } from '@/components/ui/Icon';
import { StatTile, TileRow } from '@/components/admin/stats/StatTile';
import { ColumnChart, SplitBar, RankBars, ChartNote } from '@/components/admin/stats/MiniCharts';
import { PaymentMethodChart } from '@/components/admin/stats/PaymentMethodChart';
import { DetailPanel as Panel } from '@/components/admin/members/memberCardUi';
import { AccountingHero } from '@/components/admin/comptabilite/AccountingHero';
import { MonthNav } from '@/components/admin/comptabilite/MonthNav';
import { CommitmentsPanels } from '@/components/admin/comptabilite/CommitmentsPanels';

/**
 * Comptabilité du club — « où en est mon argent ce mois-ci, et d'où vient-il ».
 *
 * ⚠️ UNE NOTION, UN CHIFFRE. « Encaissé net » n'est écrit en gros qu'au hero ; les tuiles
 * portent les AUTRES notions. Les trois ventilations (nature, moyen, encaisseur) viennent du
 * serveur et totalisent `collected` par construction — ne jamais en re-totaliser une ici.
 *
 * ⚠️ LES DEUX FAMILLES RESTENT SÉPARÉES ET NOMMÉES. L'argent encaissé d'un côté, les
 * consommations prépayées (carnet, porte-monnaie, abonnement) de l'autre. Les mêler faisait
 * annoncer 292 € au-dessus d'une liste qui en totalisait 490 (constaté le 2026-08-10) : un
 * carnet consommé occupe un terrain sans faire entrer un euro ce mois-ci.
 */
export default function AdminComptabilitePage() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const admin = isClubAdmin(useAdminRole());

  // ⚠️ Initialisés à `null` et posés dans un effet : `new Date()` dans un initializer d'état
  // fait diverger le rendu serveur du rendu client (correctif d'hydratation, ne pas défaire).
  const [year, setYear] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [today, setToday] = useState<{ year: number; month: number } | null>(null);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  // ⚠️ Les engagements ne dépendent PAS du mois affiché : ils disent où en est le club
  // AUJOURD'HUI. Chargés une fois, ils ne sont pas rejoués quand on feuillette les mois.
  const [commitments, setCommitments] = useState<AccountingCommitments | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const now = new Date();
    setYear(now.getFullYear());
    setMonth(now.getMonth() + 1);
    setToday({ year: now.getFullYear(), month: now.getMonth() + 1 });
  }, []);

  const load = useCallback(async () => {
    if (!token || !clubId || year === null || month === null) return;
    setLoading(true);
    try {
      setError(null);
      setSummary(await api.adminAccountingSummary(clubId, year, month, token));
    } catch (e) { setError(humanError(e)); }
    finally { setLoading(false); }
  }, [token, clubId, year, month]);

  useEffect(() => {
    if (ready && token && clubId && year !== null && month !== null && admin) load();
  }, [ready, token, clubId, year, month, admin, load]);

  // ⚠️ Chargé à part, et son échec ne fait pas rougir la page : ces deux panneaux sont un
  // éclairage, pas la réponse à « où en est mon mois ». Même règle que les files du tableau
  // de bord, dont l'indisponibilité masque la ligne sans alarmer sur la journée.
  useEffect(() => {
    if (!ready || !token || !clubId || !admin) return;
    let vivant = true;
    api.adminAccountingCommitments(clubId, token)
      .then((d) => { if (vivant) setCommitments(d); })
      .catch(() => { if (vivant) setCommitments(null); });
    return () => { vivant = false; };
  }, [ready, token, clubId, admin]);

  const doExport = async (format: 'journal' | 'recap') => {
    if (!token || !clubId || year === null || month === null) return;
    setExporting(true);
    try {
      setError(null);
      const { from, to } = monthRange(year, month);
      const blob = await api.adminAccountingExport(clubId, from, to, token, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${format}_${from}_${to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { setError(humanError(e)); }
    finally { setExporting(false); }
  };

  if (!admin) {
    return <div style={{ padding: 24, fontFamily: th.fontUI, color: th.textMute }}>Cette page est réservée aux administrateurs du club.</div>;
  }

  const collectedCents = summary ? toCents(summary.collected) : 0;
  const refundedCents = summary ? toCents(summary.refunded) : 0;
  const families = summary ? splitMethodFamilies(summary.totalsByMethod) : null;
  const salesCount = summary ? summary.byNature.reduce((s, n) => s + n.count, 0) : 0;
  const avgPerDay = summary ? dailyAverageCents(summary.byDay, collectedCents) : null;
  // Un « Autre » nommé par le club mérite sa ligne ; un « Autre » anonyme n'apprend rien de plus
  // que la ligne « Autre » du donut, on ne le répète pas.
  const namedMethods = summary ? summary.customMethods.filter((c) => !!c.note) : [];
  // ⚠️ Un mois où RIEN ne s'est passé se dit UNE fois. Laisser les cinq panneaux se monter
  // empilait quatre phrases quasi identiques (« Aucun encaissement ce mois-ci. » deux fois,
  // « Aucun encaissement. », « Aucune activité ce mois-ci. ») sous des titres qui promettaient
  // chacun une analyse — on lit alors une panne, pas un mois calme.
  // Le test porte sur `totalsByMethod` et non sur l'encaissé : un mois qui n'a vu QUE des
  // consommations prépayées n'est pas muet, il a juste fait entrer zéro euro.
  const muet = summary ? Object.keys(summary.totalsByMethod).length === 0 : false;

  return (
    <div>
      <AdminPageHeader style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '0 0 18px', flexWrap: 'wrap' }}>
        <h1 style={adminH1(th)}>Comptabilité</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {year !== null && month !== null && today && (
            <MonthNav
              year={year} month={month}
              maxYear={today.year} maxMonth={today.month}
              onChange={(n) => { setYear(n.year); setMonth(n.month); }}
            />
          )}
          {/* Deux fichiers pour deux lecteurs : le JOURNAL est la pièce que le comptable garde,
              le RÉCAP est ce qu'il saisit. Deux boutons plutôt qu'un menu : il n'y a que deux
              choix, et un menu demanderait un clic de plus pour la même chose. */}
          {([
            { key: 'journal' as const, label: 'Journal', titre: 'Une ligne par écriture — la pièce à conserver' },
            { key: 'recap' as const, label: 'Récapitulatif', titre: 'Une ligne par nature et par taux — ce que le comptable saisit' },
          ]).map((f) => (
            <button
              key={f.key}
              type="button"
              title={f.titre}
              onClick={() => doExport(f.key)}
              disabled={exporting || year === null || month === null}
              style={{
                border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
                borderRadius: 9, padding: '8px 14px', cursor: exporting ? 'default' : 'pointer',
                fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap',
                display: 'inline-flex', alignItems: 'center', gap: 7,
              }}
            >
              <Icon name="download" size={16} />
              {exporting ? 'Export…' : f.label}
            </button>
          ))}
        </div>
      </AdminPageHeader>

      {error && <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>}
      {loading && !summary && (
        <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, marginBottom: 16 }}>Chargement…</div>
      )}

      {summary && families && year !== null && month !== null && (
        <>
          <AccountingHero
            periodLabel={monthLabel(year, month)}
            collected={summary.collected}
            byDay={summary.byDay}
            salesCount={salesCount}
            previous={summary.previous.collected}
            lastYear={summary.lastYear.collected}
          />

          {muet ? (
            <Panel title={`Rien à compter en ${monthLabel(year, month)}`} tint={ACCENTS.blue}>
              <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: 0 }}>
                Aucun encaissement, aucun remboursement, aucune consommation de carnet sur ce
                mois. Les flèches en haut à droite mènent aux mois voisins.
              </p>
            </Panel>
          ) : (
          <>
          <TileRow style={{ marginBottom: 14 }}>
            <StatTile
              label="Remboursé" value={fmtEuros(refundedCents)} icon="repeat"
              tint={ACCENTS.coral} tone={refundedCents > 0 ? 'danger' : 'neutral'}
              hint={refundedCents > 0 ? 'déjà déduit de l’encaissé' : 'aucun remboursement'}
            />
            <StatTile
              label="Prépayé consommé" value={fmtEuros(families.prepaidCents)} icon="ticket"
              tint={ACCENTS.apricot}
              hint="payé un autre mois — hors encaissé"
            />
            <StatTile
              label="Par jour d’activité"
              value={avgPerDay === null ? '—' : fmtEuros(avgPerDay)}
              icon="chart" tint={ACCENTS.emerald}
              hint={summary.byDay.length > 0 ? `sur ${summary.byDay.length} jour${summary.byDay.length > 1 ? 's' : ''} qui ont bougé` : 'mois sans activité'}
            />
            <StatTile
              label="Encaisseurs" value={summary.byCollector.length} icon="users"
              tint={ACCENTS.violet}
              hint={summary.byCollector.length > 0 ? 'personnes et automates confondus' : 'personne ce mois-ci'}
            />
          </TileRow>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Panel title="D’où vient l’argent" tint={ACCENTS.blue}>
              {/* La question que la page ne savait pas poser : le récap ne ventilait que par
                  moyen de paiement, donc « comment » on est payé, jamais « de quoi ». */}
              <SplitBar
                slices={summary.byNature.map((n) => ({
                  key: n.nature,
                  label: saleNatureLabel(n.nature),
                  value: Math.max(0, toCents(n.amount)),
                  color: saleNatureTint(n.nature, th.accent),
                  display: fmtAmount(n.amount),
                }))}
                emptyLabel="Aucun encaissement ce mois-ci."
              />
              {summary.byNature.length > 0 && (
                <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {summary.byNature.map((n) => (
                    <li key={n.nature} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                      <span style={{ color: tintInk(th.mode, saleNatureTint(n.nature, th.accent)), fontWeight: 700 }}>
                        {saleNatureLabel(n.nature)}
                      </span>
                      <span>{n.count} vente{n.count > 1 ? 's' : ''}</span>
                      <span style={{ marginLeft: 'auto', ...moneyStyle(th, 'md') }}>{fmtAmount(n.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <div className="mb-split">
              <Panel title="Comment on vous paie" tint={ACCENTS.cyan}>
                {/* ⚠️ Le donut ne reçoit QUE les moyens d'argent : y mêler le prépayé ferait
                    un total central qui ne correspond pas à l'encaissé du hero. */}
                <PaymentMethodChart byMethod={families.money} />
                {namedMethods.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textMute, marginBottom: 8 }}>
                      Dont vos moyens à vous
                    </div>
                    {/* Un moyen que le club a baptisé lui-même s'encaisse sous « Autre », son nom
                        dans la note : la compta les fondait tous dans une seule ligne. */}
                    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {namedMethods.map((c) => (
                        <li key={c.note} style={{ display: 'flex', gap: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                          <span style={{ color: th.text, fontWeight: 600 }}>{c.note}</span>
                          <span>{c.count} ×</span>
                          <span style={{ marginLeft: 'auto', ...moneyStyle(th, 'md') }}>{fmtAmount(c.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Panel>

              <Panel title="Qui a encaissé" tint={ACCENTS.violet}>
                {/* `Payment.createdByUserId` était rempli depuis toujours et lu nulle part. */}
                <RankBars
                  color={ACCENTS.violet}
                  rows={summary.byCollector.map((c) => ({
                    key: c.userId ?? 'en-ligne',
                    label: c.name ?? 'En ligne',
                    value: Math.max(0, toCents(c.amount)),
                    display: fmtAmount(c.amount),
                    note: `${c.count} encaissement${c.count > 1 ? 's' : ''}`,
                  }))}
                  emptyLabel="Personne n’a encaissé ce mois-ci."
                />
                <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                  « En ligne » regroupe ce qui est encaissé sans personne au comptoir.
                  Un remboursement est retiré à qui l’a rendu.
                </div>
              </Panel>
            </div>

            <Panel
              title="Jour par jour"
              tint={ACCENTS.emerald}
              action={avgPerDay !== null ? (
                <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
                  moyenne : {fmtEuros(avgPerDay)}
                </span>
              ) : undefined}
            >
              {/* ⚠️ Le repère du graphe porte EXACTEMENT le chiffre de la tuile « Par jour
                  d'activité » — deux moyennes du même argent, l'une sur les jours actifs,
                  l'autre sur les jours du calendrier, se liraient comme une contradiction. */}
              <ColumnChart
                data={summary.byDay.map((d) => {
                  const v = toCents(d.net);
                  return {
                    key: d.date,
                    label: dayLabel(d.date),
                    title: `${dayLabel(d.date)} : ${fmtEuros(v)}`,
                    parts: [{
                      key: 'net',
                      value: Math.max(0, v),
                      color: v < 0 ? ACCENTS.coral : th.accentInk,
                      label: 'Encaissé',
                    }],
                  };
                })}
                formatValue={fmtEuros}
                average={avgPerDay}
                averageLabel={`moy. ${avgPerDay === null ? '' : fmtEuros(avgPerDay)}`}
                emptyLabel="Aucune activité ce mois-ci."
              />
              <div style={{ marginTop: 12, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
                À la date du mouvement : un remboursement passé ce mois-ci est retiré de ce
                mois-ci, même s’il porte sur une vente plus ancienne.
              </div>
            </Panel>

            {Object.keys(families.prepaid).length > 0 && (
              <Panel title="Consommations prépayées (pas d’argent)" tint={ACCENTS.apricot}>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {Object.entries(families.prepaid).map(([method, amount]) => (
                    <li key={method} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, borderTop: `1px solid ${th.line}`, paddingTop: 8 }}>
                      <span>{methodLabel(method)}</span>
                      <span style={{ ...moneyStyle(th, 'md', 'mute') }}>{fmtAmount(amount)}</span>
                    </li>
                  ))}
                </ul>
                <ChartNote>
                  <span aria-hidden>💡</span>
                  <span>
                    Déjà réglées par le joueur (abonnement, carnet, porte-monnaie) : elles
                    occupent un terrain sans faire entrer un euro ce mois-ci, et ne comptent
                    donc pas dans l’encaissé.
                  </span>
                </ChartNote>
              </Panel>
            )}
          </div>
          </>
          )}
        </>
      )}

      {/* ⚠️ HORS du bloc du mois, et c'est voulu : ces deux panneaux répondent à « où en est le
          club aujourd'hui », pas « qu'a fait ce mois-ci ». Ils restent donc affichés quand on
          feuillette un mois ancien — et surtout quand le mois est muet, moment où ils sont
          justement le plus utiles. */}
      {commitments && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <CommitmentsPanels data={commitments} />
        </div>
      )}
    </div>
  );
}

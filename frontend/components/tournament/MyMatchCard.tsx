'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { LIVE, PODIUM_TINTS, figure, liveInk, meta, notionInk } from '@/lib/tournament/tournamentTheme';
import { LiveDot } from '@/components/ui/atoms';
import { formatElapsed, liveMinutes } from '@/lib/tournament/tournamentDraw';
import { courtName } from '@/lib/tournament/tvScenes';
import type { MyTournamentDraw } from '@/lib/api';

/** Cadence du chrono : une minute affichée n'a pas besoin d'être rafraîchie plus souvent. */
const TICK_MS = 30_000;

/**
 * **« Mon match, mon terrain, mon heure »** — la seule chose qu'un joueur cherche en arrivant au
 * club le jour du tournoi, mise tout en haut de sa page.
 *
 * ⚠️ **LE TERRAIN EST LE MOT LE PLUS GROS DE LA PAGE**, et c'est l'audace de cette surface : il
 * doit se lire d'un coup d'œil, en marchant, par-dessus l'épaule de quelqu'un. Le nom de
 * l'adversaire, le joueur le lira en arrivant. Ne pas rééquilibrer « pour faire propre » — c'est
 * la hiérarchie qui rend la carte utile, et elle est volontairement violente.
 *
 * ⚠️ **Elle ne s'affiche qu'à un inscrit d'un tableau lancé** : la route répond 403 à qui n'a pas
 * de binôme confirmé et 404 tant que rien n'est lancé, et l'appelant ne monte alors rien. Pas
 * d'état vide ici — une carte « vous n'avez pas de match » sur la page d'un tournoi auquel on
 * n'est pas inscrit est du bruit.
 *
 * ⚠️ **Plus de cadre, plus d'ombre** (refonte du 2026-09-21) : la carte flottait au-dessus de la
 * page alors qu'elle en est le début. Un filet épais au-dessus suffit, et il porte la seule
 * couleur du module quand le match est en cours.
 */
export function MyMatchCard({ me, bare = false }: {
  me: MyTournamentDraw;
  /**
   * Posée dans un panneau (le verre de la page joueur) : pas de filet haut ni de marge basse,
   * c'est le panneau qui porte le bord. Le cockpit ne la passe pas et reste inchangé.
   */
  bare?: boolean;
}) {
  const { th } = useTheme();
  // `null` au premier rendu : l'heure du navigateur ne doit pas diverger de celle du serveur au
  // moment de l'hydratation.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  const up = me.upcoming;
  const live = up?.startedAt != null;

  // Tournoi fini pour ce binôme : on annonce la place, pas un match qui n'existe plus.
  if (!up) {
    const podium = me.rank != null && me.rank <= 3 ? PODIUM_TINTS[me.rank - 1] : null;
    return (
      <Frame rule={podium ?? th.text} bare={bare}>
        <Lead th={th}>Votre tournoi est terminé</Lead>
        {me.rank != null ? (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginTop: 6 }}>
              <span style={{
                ...figure(th, 46, 600), lineHeight: 1,
                color: podium ? notionInk(th.mode, podium) : th.text,
              }}>
                {me.rank}<span style={{ fontSize: 22 }}>{me.rank === 1 ? 'er' : 'e'}</span>
              </span>
              {me.points != null && (
                <span style={{ ...figure(th, 19), color: th.textMute }}>{me.points} pts</span>
              )}
            </div>
            <div style={{ ...meta(th, 14.5), marginTop: 4 }}>{me.team.players.join(' / ')}</div>
          </>
        ) : (
          <div style={{ ...meta(th, 14.5), marginTop: 6, lineHeight: 1.5 }}>
            Votre place sera affichée dès que les derniers matchs de votre bande seront joués.
          </div>
        )}
      </Frame>
    );
  }

  return (
    <Frame rule={live ? LIVE : th.text} bare={bare}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        {live && <LiveDot />}
        <Lead th={th}>{live ? 'Votre match est en cours' : 'Votre prochain match'}</Lead>
      </div>

      {/* Le terrain d'abord, et énorme — c'est lui qui met le joueur en mouvement. */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 14, flexWrap: 'wrap', marginTop: 6 }}>
        <span style={{
          fontFamily: th.fontUI, fontWeight: 650, fontSize: up.courtLabel ? 42 : 26,
          letterSpacing: -1, lineHeight: 1.05,
          color: up.courtLabel ? th.text : th.textMute,
        }}>
          {up.courtLabel ? courtName(up.courtLabel) : 'Terrain à venir'}
        </span>
        {live && now && (
          <span style={{ ...figure(th, 17), color: liveInk(th.mode) }}>
            {formatElapsed(liveMinutes(up.startedAt, now))}
          </span>
        )}
      </div>

      <div style={{ fontFamily: th.fontUI, fontSize: 15.5, color: th.text, marginTop: 8, lineHeight: 1.45 }}>
        {up.opponent
          ? <>contre <b style={{ fontWeight: 650 }}>{up.opponent.join(' / ')}</b></>
          : <span style={{ color: th.textMute }}>
              {up.source ? `Adversaire : ${up.source.toLowerCase()}` : 'Adversaire à déterminer'}
            </span>}
      </div>

      <div style={{ ...meta(th, 13), marginTop: 6 }}>
        {up.label} · match {up.matchNumber} · vous jouez avec {me.team.players.join(' / ')}
      </div>

      {up.courtLabel && !live && (
        <div style={{ ...meta(th, 13), marginTop: 8, lineHeight: 1.5 }}>
          Votre match suit sur ce terrain. Tenez-vous prêt, il n’a pas encore commencé.
        </div>
      )}
      {!up.courtLabel && !live && (
        <div style={{ ...meta(th, 13), marginTop: 8, lineHeight: 1.5 }}>
          Le juge-arbitre vous appellera dès qu’un terrain se libère. Gardez cette page ouverte.
        </div>
      )}
    </Frame>
  );
}

/** Le bloc d'ouverture de la page joueur : un filet épais au-dessus, et rien d'autre. */
function Frame({ rule, bare, children }: { rule: string; bare?: boolean; children: React.ReactNode }) {
  return (
    <section style={bare ? undefined : { borderTop: `3px solid ${rule}`, paddingTop: 12, marginBottom: 22 }}>
      {children}
    </section>
  );
}

/** L'annonce au-dessus du terrain. ⚠️ Plus de capitales tracées — c'est une phrase, pas une étiquette. */
function Lead({ th, children }: { th: { fontUI: string; textMute: string }; children: React.ReactNode }) {
  return (
    <div style={{ fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 500, color: th.textMute }}>
      {children}
    </div>
  );
}

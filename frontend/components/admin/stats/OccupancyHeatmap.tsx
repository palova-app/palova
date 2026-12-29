'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { cellRate, weekdayName, windowRate, type InsightCell } from '@/lib/admin/insights';

/**
 * Carte de chaleur d'occupation : sept jours × les heures d'ouverture du club.
 *
 * ⚠️ **Échelle ABSOLUE 0–100 %**, contrairement à `DayHourHeatmap` (fiche membre), dont
 * l'intensité vaut `count / max` du joueur regardé. Ici la couleur doit vouloir dire la même
 * chose partout : à l'échelle relative, le moins mauvais créneau d'un club vide se peindrait
 * « en plein », et deux clubs deviendraient incomparables. Les deux composants répondent à
 * deux questions différentes — ne pas les fusionner.
 *
 * ⚠️ **Une case fermée n'est pas une case à 0 %** : elle est neutre, sans `data-rate`, et son
 * infobulle dit « fermé ». C'est la règle de la tuile Occupation, portée jusqu'ici.
 *
 * ⚠️ La carte défile dans son PROPRE conteneur : le corps de page ne défile jamais latéralement.
 */
export function OccupancyHeatmap({
  cells, fromHour, toHour,
}: { cells: readonly InsightCell[]; fromHour: number; toHour: number }) {
  const { th } = useTheme();
  const heures = Array.from({ length: Math.max(0, toHour - fromHour) }, (_, i) => fromHour + i);
  const jours = [1, 2, 3, 4, 5, 6, 7];
  const par = new Map(cells.map((c) => [`${c.weekday}:${c.hour}`, c]));

  // ⚠️ Taille NATURELLE en pixels, jamais `width: 100%` : étirée sur 1 200 px de large, la
  // carte donnait des cases de 65 px qui se lisent comme une grille décorative, et des
  // initiales de jour hautes comme des titres. Une carte de chaleur est dense — c'est sa
  // densité qui laisse voir la forme de la semaine. Sur téléphone, c'est le conteneur qui
  // défile (jamais le corps de page).
  const cote = 26, ecart = 3, padL = 22, padB = 16;
  const W = padL + Math.max(1, heures.length) * (cote + ecart) - ecart;
  const H = jours.length * (cote + ecart) - ecart + padB;
  const taux = windowRate(cells);

  return (
    <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
      <svg
        width={W} height={H} viewBox={`0 0 ${W} ${H}`}
        role="img" aria-label="Occupation par jour et par heure"
        style={{ display: 'block', maxWidth: 'none' }}
      >
        {jours.map((d, i) => (
          <text key={`j${d}`} x={0} y={i * (cote + ecart) + cote - 3}
            fontFamily={th.fontMono} fontSize={9} fill={th.textFaint}>
            {weekdayName(d).slice(0, 1).toUpperCase()}
          </text>
        ))}
        {heures.filter((h) => h % 3 === 0).map((h) => (
          <text key={`h${h}`} x={padL + (h - fromHour) * (cote + ecart) + cote / 2} y={H - 3}
            textAnchor="middle" fontFamily={th.fontMono} fontSize={8} fill={th.textFaint}>{h}h</text>
        ))}
        {jours.map((d, i) => heures.map((h) => {
          const c = par.get(`${d}:${h}`) ?? { weekday: d, hour: h, openMin: 0, soldMin: 0 };
          const taux = cellRate(c);
          const ferme = taux == null;
          const titre = ferme
            ? `${weekdayName(d)} ${h}h : fermé`
            : `${weekdayName(d)} ${h}h : ${Math.round(taux * 100)} % · ${c.soldMin} min vendues sur ${c.openMin}`;
          return (
            <rect
              key={`${d}-${h}`}
              {...(ferme ? {} : { 'data-rate': String(taux) })}
              x={padL + (h - fromHour) * (cote + ecart)} y={i * (cote + ecart)}
              width={cote} height={cote} rx={3}
              fill={ferme ? th.surface2 : th.accent}
              // Plancher de 10 % d'opacité : une case ouverte mais vide doit rester
              // distinguable d'une case fermée, sinon les deux se lisent pareil.
              opacity={ferme ? 1 : 0.1 + (taux ?? 0) * 0.9}
            >
              <title>{titre}</title>
            </rect>
          );
        }))}
      </svg>
      {/* ⚠️ Une carte de chaleur SANS ÉCHELLE est une décoration : rien ne dit ce que les
          bleus veulent dire, et pas un pourcentage n'apparaît à l'écran. La légende porte
          donc les deux bouts de l'échelle — absolue, la même dans tous les clubs — et la
          moyenne de la période, qui ancre la lecture. */}
      <Legende taux={taux} />
    </div>
  );
}

function Legende({ taux }: { taux: number | null }) {
  const { th } = useTheme();
  const paliers = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      marginTop: 10, fontFamily: th.fontUI, fontSize: 11.5, color: th.textMute,
    }}>
      <span>Occupation</span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>0 %</span>
        {paliers.map((p) => (
          <span key={p} aria-hidden style={{
            width: 16, height: 9, borderRadius: 2,
            background: th.accent, opacity: 0.1 + p * 0.9,
          }} />
        ))}
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>100 %</span>
      </span>
      <span aria-hidden style={{ width: 1, height: 12, background: th.line }} />
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <span aria-hidden style={{ width: 10, height: 9, borderRadius: 2, background: th.surface2 }} />
        fermé
      </span>
      {/* ⚠️ `null` (rien d'ouvert sur la période) ne s'écrit pas « 0 % » : la moyenne
          disparaît, elle ne ment pas. */}
      {taux != null && (
        <span style={{ marginLeft: 'auto', color: th.text, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
          Moyenne : {Math.round(taux * 100)} %
        </span>
      )}
    </div>
  );
}

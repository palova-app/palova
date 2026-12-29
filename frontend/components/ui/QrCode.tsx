'use client';
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

/**
 * Un QR code rendu en SVG.
 *
 * ⚠️ **On ne dessine pas un module par rectangle.** Un QR de version 5 fait 37×37 = 1369
 * modules ; en `<rect>` séparés, le DOM enfle et l'impression bave sur les jointures (deux
 * carrés voisins laissent un cheveu blanc entre eux, que certaines imprimantes rendent en
 * grille grise). Un seul `<path>` : chaque module noir devient une commande `M…h…v…h…z`, les
 * bords se joignent exactement.
 *
 * ⚠️ **Marge tranquille de 4 modules, jamais zéro.** La norme ISO/IEC 18004 l'exige : sans
 * elle, un lecteur ne distingue plus le code de ce qui l'entoure. C'est le défaut du QR qui
 * « marche sur l'écran mais pas sur l'affiche ».
 *
 * ⚠️ **Correction d'erreur au niveau M** (~15 %) : un QR affiché sur un écran de salle ou
 * collé au comptoir se lit de travers, de loin, parfois avec un doigt dessus. `L` économise
 * quelques modules pour un code qui refuse de se lire dès qu'il est sali.
 */
export function QrCode({ value, size = 220, dark = '#181510', light = '#ffffff', title }: {
  value: string;
  /** Côté du carré rendu, en pixels CSS. Le SVG est vectoriel : il s'imprime net à toute taille. */
  size?: number;
  dark?: string;
  light?: string;
  /** Nom accessible — un QR sans alternative textuelle est une image vide pour un lecteur d'écran. */
  title?: string;
}) {
  const { path, extent } = useMemo(() => {
    // typeNumber 0 = « choisis la plus petite version qui contient le texte ».
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    const QUIET = 4;
    const cmds: string[] = [];
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) cmds.push(`M${col + QUIET} ${row + QUIET}h1v1h-1z`);
      }
    }
    return { path: cmds.join(''), extent: count + QUIET * 2 };
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${extent} ${extent}`}
      role="img"
      aria-label={title ?? 'QR code'}
      // `crispEdges` : sans lui, l'antialiasing du navigateur adoucit les bords des modules et
      // les lecteurs les plus lents peinent sur un petit rendu.
      shapeRendering="crispEdges"
      style={{ display: 'block', borderRadius: 8 }}
    >
      <rect width={extent} height={extent} fill={light} />
      <path d={path} fill={dark} />
    </svg>
  );
}

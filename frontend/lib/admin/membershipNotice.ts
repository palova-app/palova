// Message de conséquence, identique partout où une action peut créer une adhésion à un
// nouveau club (rejoindre une partie, ouvrir son chat, acheter une offre) — un seul texte
// pour ne pas laisser deux formulations diverger avec le temps.
export function newClubNotice(clubName: string): string {
  return `Vous rejoignez aussi le club ${clubName}.`;
}

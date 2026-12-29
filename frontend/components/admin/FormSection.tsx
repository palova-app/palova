'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { kicker, blend } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';

/**
 * Un groupe de champs d'une modale de création, rendu en CARTE. Écrit UNE fois, posé dans les
 * TROIS : « Nouvel événement » du planning, « Nouveau tournoi », « Nouvelle animation ».
 *
 * ⚠️ Les deux modales d'épreuve étaient une pile plate de libellés et de champs nus : à vide,
 * elles se lisaient comme un vidage de formulaire, sans point d'entrée — exactement le défaut
 * corrigé sur le planning le 2026-09-12. La carte porte son titre en `kicker`, le SEUL style de
 * titre de bloc, les légendes de champ (`fieldLabel`) étant d'un rang en dessous.
 *
 * ⚠️ À déclarer HORS du composant qui la rend. Déclarée à l'intérieur, son type change à chaque
 * rendu : React démonte ses enfants et le champ en cours de saisie perd le focus.
 */
export function FormSection({ title, icon, children }: {
  title: string; icon?: IconName; children: ReactNode;
}) {
  const { th } = useTheme();
  return (
    <section style={{
      background: th.surface, border: `1px solid ${th.line}`, borderRadius: 16,
      padding: '14px 15px 15px', boxShadow: `0 1px 2px ${blend(th.text, th.surface, 0.05)}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 11 }}>
        {icon && <Icon name={icon} size={14} color={th.textFaint} />}
        <span style={kicker(th)}>{title}</span>
      </div>
      {children}
    </section>
  );
}

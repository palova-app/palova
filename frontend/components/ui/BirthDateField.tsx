'use client';

import { CSSProperties, ReactNode, useId, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { BIRTH_DATE_HINT, birthDateSummary, birthDateText, maskBirthDate, parseBirthDate } from '@/lib/birthDate';

interface BirthDateFieldProps {
  /** Valeur "YYYY-MM-DD" (chaîne vide = non renseignée). */
  value: string;
  /** Appelé à chaque frappe : la clé quand la saisie est une date valide, '' sinon. */
  onChange: (key: string) => void;
  /** Nom accessible du champ — OBLIGATOIRE (cf. invariant « tout déclencheur nomme son objet »). */
  ariaLabel: string;
  /** Style du champ nu ; l'hôte le surcharge quand il a sa propre grammaire (grille admin). */
  inputStyle?: CSSProperties;
  /**
   * Chrome fourni par l'hôte autour du champ (FieldShell du profil, cellule de grille admin).
   * `focused` permet à l'hôte de colorer sa boîte comme ses autres champs. L'aide, elle, est
   * TOUJOURS rendue dessous, hors de cette enveloppe — comme les messages d'erreur voisins.
   */
  wrap?: (input: ReactNode, focused: boolean) => ReactNode;
  maxWidth?: number | string;
  /** Taille de l'aide (l'admin écrit plus petit que le profil). */
  hintSize?: number;
}

/**
 * Champ de date de naissance : on la TAPE, il n'y a pas de calendrier.
 * Ni popup maison (feuilleter 40 ans de mois n'a aucun sens), ni picker natif du navigateur.
 * L'aide est portée par trois choses : le gabarit en placeholder, les « / » posées toutes
 * seules par le masque, et la ligne sous le champ — qui confirme la date en toutes lettres
 * avec l'âge une fois la saisie complète, et affiche l'erreur quand elle ne l'est pas.
 */
export function BirthDateField({
  value, onChange, ariaLabel, inputStyle, wrap, maxWidth, hintSize = 12,
}: BirthDateFieldProps) {
  const { th } = useTheme();
  const hintId = useId();
  const [text, setText] = useState(() => (value ? birthDateText(value) : ''));
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);

  // Resynchronise sur la valeur externe (chargement du profil, changement de membre) — pendant
  // le rendu, pas dans un effet (motif « adjusting state when a prop changes » de React : pas de
  // second rendu avec la valeur périmée). ⚠️ Deux gardes indispensables : `synced` limite le
  // recalage à un VRAI changement de prop, et la comparaison de clés laisse la saisie en cours
  // tranquille — le composant émet `''` à chaque frappe encore incomplète, ce qui reviendrait
  // sinon en `value` vide et effacerait le champ sous les doigts.
  const [synced, setSynced] = useState(value);
  if (value !== synced) {
    setSynced(value);
    if ((parseBirthDate(text).key ?? '') !== value) {
      setText(value ? birthDateText(value) : '');
      setTouched(false);
    }
  }

  const parsed = parseBirthDate(text);
  // Pendant la frappe, une date encore incomplète n'est pas une faute : on ne la signale
  // qu'une fois le champ quitté. Une date complète mais impossible (31/02) l'est tout de suite.
  const showError = parsed.error !== null && (!parsed.incomplete || (touched && !focused));
  const message = showError ? parsed.error : parsed.key ? birthDateSummary(parsed.key) : BIRTH_DATE_HINT;

  const change = (raw: string) => {
    const next = maskBirthDate(raw, text);
    setText(next);
    onChange(parseBirthDate(next).key ?? '');
  };

  const bare: CSSProperties = {
    width: '100%', boxSizing: 'border-box', background: 'transparent', border: 'none', outline: 'none',
    padding: 0, margin: 0, fontFamily: th.fontUI, fontSize: 16.5, color: th.text,
  };

  const input = (
    <input
      aria-label={ariaLabel}
      aria-describedby={hintId}
      aria-invalid={showError || undefined}
      inputMode="numeric"
      placeholder="jj/mm/aaaa"
      value={text}
      onChange={(e) => change(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); setTouched(true); }}
      style={{ ...bare, ...inputStyle }}
    />
  );

  return (
    <div style={maxWidth !== undefined ? { maxWidth } : undefined}>
      {wrap ? wrap(input, focused) : input}
      <span id={hintId} style={{
        display: 'block', marginTop: 5, fontFamily: th.fontUI, fontSize: hintSize,
        color: showError ? th.danger : parsed.key ? th.textMute : th.textFaint,
      }}>{message}</span>
    </div>
  );
}

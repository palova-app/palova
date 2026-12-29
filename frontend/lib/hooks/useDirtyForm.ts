'use client';
import { useRef } from 'react';

const strip = (form: unknown, ignore: string[]): string => {
  if (form == null || typeof form !== 'object') return JSON.stringify(form ?? null);
  const kept: Record<string, unknown> = {};
  for (const k of Object.keys(form as Record<string, unknown>).sort()) {
    if (!ignore.includes(k)) kept[k] = (form as Record<string, unknown>)[k];
  }
  return JSON.stringify(kept);
};

/**
 * Vrai dès que `form` diffère de sa valeur au premier rendu NON NUL. Sert de garde de
 * fermeture au DialogShell.
 *
 * ⚠️ Passer `null`/`undefined` quand le formulaire est FERMÉ — ex. `useDirtyForm(open ? form
 * : null)`. C'est ce qui réarme la garde entre deux ouvertures : le hook oublie alors son
 * instantané et se re-baseline sur le premier `form` non nul qui suit. Sans ça, l'appelant
 * étant en général la PAGE (montée en permanence) et non le dialogue (qui monte/démonte),
 * l'instantané se figerait au tout premier rendu de la page — souvent avant que le formulaire
 * ait été rempli par un `startEdit` — et `dirty` passerait à vrai dès l'ouverture, avant toute
 * frappe.
 *
 * ⚠️ `ignore` liste les champs écrits IMMÉDIATEMENT en base (ex. `groupChatEnabled`, cf.
 * `toggleGroupChat` sur /admin/tournaments et /admin/events) : ils modifient `form` sans qu'il
 * reste rien à enregistrer, et les compter ferait alerter à tort à la fermeture.
 *
 * Les clés sont triées avant comparaison : un `{...form, name}` réordonne les clés sans rien
 * changer au fond.
 */
export function useDirtyForm(form: unknown, ignore: string[] = []): boolean {
  const initial = useRef<string | null>(null);
  if (form == null) {
    initial.current = null;
    return false;
  }
  const current = strip(form, ignore);
  if (initial.current === null) initial.current = current;
  return initial.current !== current;
}

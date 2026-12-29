/** Décision d'Émil : préparation autorisée, livraison email toujours fermée. */
export const BROADCAST_EMAIL_ENABLED = false;

function limit(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function broadcastEmailCapacity() {
  return {
    enabled: BROADCAST_EMAIL_ENABLED,
    dailyLimit: limit(process.env.BROADCAST_EMAIL_DAILY_LIMIT),
    monthlyLimit: limit(process.env.BROADCAST_EMAIL_MONTHLY_LIMIT),
    available: 0,
    providerRemaining: null,
  };
}

/** [] reste vide : enlever le dernier membre ne doit jamais cibler tout le club. */
export function broadcastTarget(ids?: string[] | null): string[] | null {
  if (ids == null) return null;
  if (!Array.isArray(ids) || ids.length > 5000 || ids.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new Error('VALIDATION_ERROR');
  }
  return [...new Set(ids)];
}

export function broadcastUrl(value?: string | null): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new Error('VALIDATION_ERROR');
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    return url.href;
  } catch { throw new Error('VALIDATION_ERROR'); }
}

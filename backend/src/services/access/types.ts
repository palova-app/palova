/** Ce que Palova demande à une serrure connectée, quelle que soit sa marque. */
export interface AccessWindow { from: Date; to: Date }
export interface AccessArea { id: string; name: string }

export interface AccessProvider {
  listAreas(): Promise<AccessArea[]>;
  /** Renvoie l'identifiant de l'accès créé. ⚠️ Pas le code : il se demande ensuite. */
  create(areaId: string, name: string, window: AccessWindow): Promise<string>;
  update(areaId: string, accessId: string, window: AccessWindow): Promise<void>;
  /** Un accès déjà disparu vaut une suppression réussie. */
  remove(areaId: string, accessId: string): Promise<void>;
  /** `null` = pas encore prêt. */
  code(areaId: string, accessId: string): Promise<string | null>;
}

export const ACCESS_MODES = ['NONE', 'STATIC', 'NEOP'] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];
export type GrantStatus = 'PENDING_CODE' | 'ACTIVE' | 'FAILED' | 'REVOKED' | 'REVOKE_FAILED';

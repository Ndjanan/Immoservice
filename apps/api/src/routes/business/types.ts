import type { Bindings } from '../../env';

/** Environnement Hono des routes commerçant : businessId/userId sont posés par requireBusiness, depuis le JWT. */
export type BusinessEnv = {
  Bindings: Bindings;
  Variables: { businessId: string; userId: string; businessRole: import('../../db/businesses').BusinessRole };
};

/** Ligne de base de données (colonnes selon le modèle commun). */
export type Row = Record<string, any>;

/** Erreur « métier » : code stable + message en français affiché tel quel à l'équipe. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

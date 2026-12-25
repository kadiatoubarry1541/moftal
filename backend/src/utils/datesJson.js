// Les modèles rangent leurs dates sous « created_at » / « updated_at », alors que
// les écrans lisent « createdAt » / « updatedAt » : la date s'affichait « Invalid
// Date » (messages de quartier et de région, demandes d'amis, dons, publications…).
// Toute fiche envoyée porte donc les deux noms.
import { Model } from 'sequelize';

const toJSONOriginal = Model.prototype.toJSON;
Model.prototype.toJSON = function toJSON() {
  const o = toJSONOriginal.call(this);
  if (o.created_at !== undefined && o.createdAt === undefined) o.createdAt = o.created_at;
  if (o.updated_at !== undefined && o.updatedAt === undefined) o.updatedAt = o.updated_at;
  return o;
};

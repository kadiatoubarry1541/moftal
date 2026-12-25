import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';

class GalleryPoints extends Model {}

GalleryPoints.init({
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  numeroH: {
    type: DataTypes.STRING(255),
    allowNull: false,
    unique: true,
    field: 'numero_h'
  },
  pointsDisponibles: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    field: 'points_disponibles'
  },
  totalAchete: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    field: 'total_achete'
  },
  // Fin de validité des points achetés (vide : sans limite)
  expiresAt: {
    type: DataTypes.DATE,
    field: 'expires_at'
  }
}, {
  sequelize,
  modelName: 'GalleryPoints',
  tableName: 'gallery_points',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at'
});

/** Points encore utilisables : 0 quand leur validité est dépassée (comme à la dépense). */
export const pointsUtilisables = (pts) =>
  (!pts || (pts.expiresAt && new Date(pts.expiresAt) < new Date()) ? 0 : pts.pointsDisponibles || 0);

export default GalleryPoints;

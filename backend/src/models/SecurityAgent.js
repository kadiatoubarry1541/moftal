import { DataTypes, Model, Op } from 'sequelize';
import { sequelize } from '../../config/database.js';

class SecurityAgent extends Model {
  // Méthodes statiques
  static async getAgentsByRegion(region) {
    return await this.findAll({
      where: { region, isActive: true },
      order: [['name', 'ASC']]
    });
  }

  static async getAgentsByCountry(country) {
    return await this.findAll({
      where: { country: country || 'Guinée', isActive: true },
      order: [['name', 'ASC']]
    });
  }

  static async getCountriesWithAgents() {
    const rows = await this.findAll({
      attributes: ['country'],
      where: { isActive: true },
      raw: true
    });
    return [...new Set(rows.map(r => r.country).filter(Boolean))].sort();
  }

  static async searchAgents(query) {
    return await this.findAll({
      where: {
        isActive: true,
        [Op.or]: [
          { name: { [Op.iLike]: `%${query}%` } },
          { agency: { [Op.iLike]: `%${query}%` } },
          { region: { [Op.iLike]: `%${query}%` } },
          { city: { [Op.iLike]: `%${query}%` } }
        ]
      },
      order: [['name', 'ASC']]
    });
  }

  /**
   * Agents actifs les plus proches d'un point (distance en km, à vol d'oiseau),
   * seulement ceux dont la position est connue. Calcul en JavaScript : pas besoin
   * d'extension de base de données pour quelques centaines d'agents.
   */
  static async getNearbyAgents(latitude, longitude, { limite = 3, rayonKm = 50, country } = {}) {
    const agents = await this.findAll({ where: { isActive: true, ...(country ? { country } : {}) } });
    const rad = (d) => (Number(d) * Math.PI) / 180;
    const distance = (lat, lng) => {
      const dLat = rad(lat) - rad(latitude);
      const dLon = rad(lng) - rad(longitude);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(latitude)) * Math.cos(rad(lat)) * Math.sin(dLon / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(h));
    };
    return agents
      .map((a) => {
        const c = a.coordinates || {};
        const lat = Number(c.lat ?? c.latitude);
        const lng = Number(c.lng ?? c.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return { agent: a, distanceKm: Math.round(distance(lat, lng) * 10) / 10 };
      })
      .filter((x) => x && x.distanceKm <= rayonKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, limite);
  }
}

// Définition du modèle
SecurityAgent.init({
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  agency: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Agence de sécurité'
  },
  badgeNumber: {
    type: DataTypes.STRING,
    field: 'badge_number',
    comment: 'Numéro de badge'
  },
  country: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Pays où l\'agent exerce (chaque pays a sa propre sécurité)'
  },
  region: {
    type: DataTypes.STRING,
    allowNull: true
  },
  city: {
    type: DataTypes.STRING,
    allowNull: false
  },
  address: {
    type: DataTypes.TEXT
  },
  phone: {
    type: DataTypes.STRING,
    allowNull: false
  },
  emergencyPhone: {
    type: DataTypes.STRING,
    comment: 'Numéro d\'urgence'
  },
  email: {
    type: DataTypes.STRING,
    validate: {
      isEmail: true
    }
  },
  specialties: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Spécialités de sécurité'
  },
  experience: {
    type: DataTypes.INTEGER,
    comment: 'Années d\'expérience'
  },
  coordinates: {
    type: DataTypes.JSON,
    comment: 'Coordonnées GPS {lat, lng}'
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'is_active'
  },
  isAvailable: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'is_available'
  },
  rating: {
    type: DataTypes.DECIMAL(3, 2),
    defaultValue: 0,
    comment: 'Note moyenne (0-5)'
  },
  reviews: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Avis des clients'
  },
  hourlyRate: {
    type: DataTypes.DECIMAL(10, 2),
    comment: 'Tarif horaire'
  },
  createdBy: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'NumeroH de l\'administrateur qui a créé l\'agent'
  }
}, {
  sequelize,
  modelName: 'SecurityAgent',
  tableName: 'security_agents',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    {
      fields: ['country']
    },
    {
      fields: ['region']
    },
    {
      fields: ['city']
    },
    {
      fields: ['is_active', 'is_available']
    },
    {
      unique: true,
      fields: ['badge_number']
    }
  ]
});

export default SecurityAgent;



import { DataTypes, Model } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { finEssaiGratuit } from '../utils/lancement.js';

class Professor extends Model {
  /** Fin de la période gratuite ou payée (3 mois gratuits dès l'inscription, jamais comptés avant le lancement). */
  get finAbonnement() {
    return this.subscriptionValidUntil ? new Date(this.subscriptionValidUntil) : finEssaiGratuit(this.created_at);
  }

  /** À jour de son abonnement ? Sinon il reste visible, mais ne voit plus ses demandes (règle 6). */
  get aJour() { return this.finAbonnement > new Date(); }

  // Méthodes d'instance
  getStudentCount() {
    return this.students ? this.students.length : 0;
  }

  getRating() {
    if (!this.ratings || this.ratings.length === 0) return 0;
    const sum = this.ratings.reduce((acc, rating) => acc + rating.value, 0);
    return sum / this.ratings.length;
  }

  // Méthodes statiques
  static async getAvailableProfessors() {
    return await this.findAll({
      where: { isActive: true, isAvailable: true },
      order: [['created_at', 'DESC']]
    });
  }

  static async getProfessorStats() {
    const professors = await this.findAll({
      attributes: ['id', 'name', 'specialty', 'experience'],
      include: [{
        model: this.sequelize.models.ProfessorRequest,
        as: 'requests',
        attributes: ['id']
      }]
    });

    return professors.map(professor => ({
      id: professor.id,
      name: professor.name,
      specialty: professor.specialty,
      experience: professor.experience,
      requestCount: professor.requests ? professor.requests.length : 0
    }));
  }
}

// Définition du modèle
Professor.init({
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  specialty: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Spécialité du professeur'
  },
  experience: {
    type: DataTypes.INTEGER,
    comment: 'Années d\'expérience'
  },
  qualifications: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Qualifications et diplômes'
  },
  bio: {
    type: DataTypes.TEXT,
    comment: 'Biographie du professeur'
  },
  contactInfo: {
    type: DataTypes.JSON,
    defaultValue: {},
    comment: 'Informations de contact'
  },
  hourlyRate: {
    type: DataTypes.DECIMAL(10, 2),
    comment: 'Tarif horaire'
  },
  availability: {
    type: DataTypes.JSON,
    defaultValue: {},
    comment: 'Disponibilités du professeur'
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
  city: {
    type: DataTypes.STRING(120),
    comment: 'Ville / quartier où il enseigne'
  },
  decision: {
    type: DataTypes.STRING(20),
    comment: "Décision de l'admin : NULL (en attente), approved, rejected"
  },
  decisionReason: {
    type: DataTypes.TEXT,
    field: 'decision_reason',
    comment: 'Motif du refus, montré au professeur'
  },
  subscriptionValidUntil: {
    type: DataTypes.DATE,
    field: 'subscription_valid_until',
    comment: 'Fin de la période gratuite ou payée (Visibilité)'
  },
  numeroH: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'NumeroH du compte utilisateur (si auto-inscription comme professeur)'
  },
  createdBy: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'NumeroH de l\'administrateur ou du professeur qui a créé le profil'
  },
  ratings: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Évaluations des étudiants'
  }
}, {
  sequelize,
  modelName: 'Professor',
  tableName: 'professors',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    {
      fields: ['specialty']
    },
    {
      // Index sur les colonnes SQL réelles (snake_case)
      fields: ['is_active', 'is_available']
    }
  ]
});

export default Professor;



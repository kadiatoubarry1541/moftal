import { DataTypes, Model, Op } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { estTesteur } from '../utils/lancement.js';

// Visible publiquement : abonnement actif, ou expiré mais encore dans le délai
// de grâce (« overdue » : le compte n'est bloqué qu'après 3 mois sans paiement)
export const STATUTS_VISIBLES = ['active', 'overdue'];

class ProfessionalAccount extends Model {
  static async getPendingAccounts() {
    return await this.findAll({
      where: { status: 'pending' },
      order: [['created_at', 'DESC']]
    });
  }

  static async getApprovedByType(type) {
    return await this.findAll({
      where: { type, status: 'approved', isActive: true, subscriptionStatus: { [Op.in]: STATUTS_VISIBLES } },
      order: [['name', 'ASC']]
    });
  }

  static async getByOwner(ownerNumeroH) {
    return await this.findAll({
      where: { ownerNumeroH, isActive: true },
      order: [['created_at', 'DESC']]
    });
  }

  static async searchAccounts(query, type = null) {
    const where = {
      status: 'approved',
      isActive: true,
      subscriptionStatus: { [Op.in]: STATUTS_VISIBLES },
      [Op.or]: [
        { name: { [Op.iLike]: `%${query}%` } },
        { description: { [Op.iLike]: `%${query}%` } },
        { city: { [Op.iLike]: `%${query}%` } }
      ]
    };
    if (type) where.type = type;
    return await this.findAll({ where, order: [['name', 'ASC']] });
  }
}

ProfessionalAccount.init({
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  type: {
    type: DataTypes.ENUM(
      'clinic',
      'health_worker', // médecin / agent de santé individuel
      'security_agency',
      'journalist',
      'enterprise',
      'school',
      'supplier',
      'scientist',
      'ngo',
      'mosque',      // mosquée / madrasa : fidèles, dons, Coran
      'madrasa',     // formation religieuse indépendante : daroul, médersa, franco-arabe
      'commerce',    // boutique / commerce : stock, ventes, clients
      // Types spécifiques au secteur Échanges
      'vendor',      // vendeurs / détaillants
      'producer',    // entreprises de production
      'broker',      // démarcheurs / agents pour location de maisons
      'restaurant',  // restauration : menu, commandes, appel direct
      'transport',   // taxi, moto, livraison à domicile
      'beauty',      // salon de beauté, coiffeur, spa
      'artisan',     // plombier, électricien, menuisier, soudeur
      'mairie',      // mairie / état civil : mariages, naissances, décès, résidences
      'reseau',      // association / réseau communautaire : membres, projets, cotisations
      'lawyer',        // Juridique : avocat / cabinet d'avocats (100 % privé)
      'legal_advisor', // Juridique : cabinet de conseil juridique (100 % privé)
      'moftal_vendor' // vendeur inscrit sur le marketplace Échange Moftal (primaire/secondaire/tertiaire)
    ),
    allowNull: false
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    defaultValue: ''
  },
  address: {
    type: DataTypes.STRING,
    defaultValue: ''
  },
  city: {
    type: DataTypes.STRING,
    defaultValue: ''
  },
  country: {
    type: DataTypes.STRING,
    defaultValue: ''
  },
  phone: {
    type: DataTypes.STRING,
    defaultValue: ''
  },
  email: {
    type: DataTypes.STRING,
    defaultValue: '',
    validate: {
      isEmailOrEmpty(value) {
        if (value && value.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          throw new Error('Email invalide');
        }
      }
    }
  },
  services: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Liste des services proposés'
  },
  specialties: {
    type: DataTypes.JSON,
    defaultValue: [],
    comment: 'Spécialités (pour cliniques, écoles, etc.)'
  },
  ownerNumeroH: {
    type: DataTypes.STRING,
    allowNull: false,
    field: 'owner_numero_h',
    comment: 'NumeroH du propriétaire qui a inscrit ce compte'
  },
  status: {
    type: DataTypes.ENUM('pending', 'approved', 'rejected'),
    defaultValue: 'pending'
  },
  approvedAt: {
    type: DataTypes.DATE,
    field: 'approved_at',
    allowNull: true
  },
  approvedBy: {
    type: DataTypes.STRING,
    field: 'approved_by',
    allowNull: true,
    comment: 'NumeroH de l\'admin qui a approuvé'
  },
  rejectionReason: {
    type: DataTypes.TEXT,
    field: 'rejection_reason',
    allowNull: true
  },
  photo: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  justificatifDocument: {
    type: DataTypes.TEXT,
    allowNull: true,
    field: 'justificatif_document',
    comment: 'Document prouvant l\'activité (diplôme, agrément, Kbis…) : URL ou base64'
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true
  },
  // Position de l'établissement (posée par le pro) — jamais publique : donnée au
  // client d'un rendez-vous accepté (voir utils/positionPro.js)
  latitude: { type: DataTypes.DOUBLE, allowNull: true },
  longitude: { type: DataTypes.DOUBLE, allowNull: true },
  repere: { type: DataTypes.TEXT, allowNull: true, comment: 'Repère écrit : « portail bleu en face de la mosquée »' },
  photoFacade: { type: DataTypes.TEXT, allowNull: true, field: 'photo_facade' },
  quartierGps: { type: DataTypes.STRING, allowNull: true, field: 'quartier_gps' },
  positionAVerifier: { type: DataTypes.BOOLEAN, defaultValue: false, field: 'position_a_verifier' },
  positionLe: { type: DataTypes.DATE, allowNull: true, field: 'position_le' },
  // Sous-secteur Échanges : primaire / secondaire / tertiaire
  // Obligatoire pour vendor, supplier, producer, broker
  // null pour tous les autres types
  subSector: {
    type: DataTypes.ENUM('primaire', 'secondaire', 'tertiaire'),
    allowNull: true,
    defaultValue: null,
    field: 'sub_sector'
  },
  // Statut d'abonnement / de paiement du compte pro
  subscriptionStatus: {
    // never_paid : approuvé mais jamais payé
    // active     : abonnement en règle, visible et utilisable
    // overdue    : en retard mais encore visible (optionnel pour plus tard)
    // blocked    : bloqué pour impayés
    type: DataTypes.ENUM('never_paid', 'active', 'overdue', 'blocked'),
    allowNull: false,
    defaultValue: 'never_paid',
    field: 'subscription_status'
  },
  subscriptionValidUntil: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'subscription_valid_until'
  },
  gestionInterneValidUntil: {
    type: DataTypes.DATE,
    allowNull: true,
    field: 'gestion_interne_valid_until',
    comment: 'Date jusqu\'à laquelle la Gestion Interne est active (inclut la visibilité)'
  },
  // Coordonnées de paiement fournies par le professionnel (Orange Money / compte bancaire)
  billingInfo: {
    type: DataTypes.JSON,
    allowNull: true,
    comment: 'Informations de paiement du professionnel (jamais exposées publiquement)'
  },
  // Code tenant Gestion Interne (ex: CLIN-GN-00001, NGO-GN-00002)
  // Attribut en snake_case pour correspondre à ce qu'attend le frontend (a.tenant_code)
  tenant_code: {
    type: DataTypes.STRING(50),
    allowNull: true,
    unique: true
  },
  // Visibilité accordée par le super admin (G7) au petit admin (G0)
  grantedToSubAdmin: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
    field: 'granted_to_sub_admin',
    comment: 'Si true, le petit admin (G0) peut voir ce compte même hors du quota 50%'
  },
  // Formule choisie à l'inscription : 'visibility' = Visibilité + Rendez-vous
  // (pas de Gestion Interne sans paiement) ; 'full' = + Gestion Interne.
  // NULL = compte créé avant cette colonne → traité comme 'full'.
  planType: {
    type: DataTypes.STRING(20),
    allowNull: true,
    field: 'plan_type'
  },
  // Indique si le compte est encore en période d'essai gratuit (3 mois)
  isTrial: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    field: 'is_trial',
    comment: 'true = essai gratuit en cours ; false = compte payant'
  },
  // Inscrit avant le lancement : jamais bloqué automatiquement (calculé, pas en base)
  sansBlocageAuto: {
    type: DataTypes.VIRTUAL,
    get() { return estTesteur(this.dataValues); }
  }
}, {
  sequelize,
  modelName: 'ProfessionalAccount',
  tableName: 'professional_accounts',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['type'] },
    { fields: ['status'] },
    { fields: ['owner_numero_h'] },
    { fields: ['type', 'status'] },
    { fields: ['subscription_status'] }
  ]
});

export default ProfessionalAccount;

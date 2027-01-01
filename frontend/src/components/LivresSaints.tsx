import { trHors } from "../i18n/traduction";
import { useTraduction } from "../i18n/traduction";
import { useState, useEffect } from 'react';
import ErreurChargement from './ErreurChargement';

// Livres saints : section de la page Récit (Histoire de l'humanité).
// Livres et PDF enregistrés en base (/api/faith/books) ; rien n'est gardé dans le téléphone.

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5002';

interface HolyBook {
  id: string;
  title: string;
  author: string;
  description: string;
  content: string;
  language: string;
  category: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  reflexions?: string; // Réflexions spécifiques à ce livre
  /** Version PDF du livre, si disponible */
  pdfUrl?: string;
}

export default function LivresSaints() {
  const { tr } = useTraduction()
  const [holyBooks, setHolyBooks] = useState<HolyBook[]>([]);
  const [showReflexionsModal, setShowReflexionsModal] = useState(false);
  const [selectedBookForReflexions, setSelectedBookForReflexions] = useState<HolyBook | null>(null);
  const [selectedBookForReading, setSelectedBookForReading] = useState<HolyBook | null>(null);
  const [showAddBookForm, setShowAddBookForm] = useState(false);
  const [newBook, setNewBook] = useState({ title: '', description: '', author: '', language: 'Français', category: 'Islam' });
  const [bookPdfFile, setBookPdfFile] = useState<File | null>(null);
  const [uploadingBook, setUploadingBook] = useState(false);

  // Le serveur n'a pas répondu : on l'affiche (jamais de faux livres)
  const [erreurLivres, setErreurLivres] = useState(false);
  const loadHolyBooks = async () => {
    try {
      const token = localStorage.getItem("token");
      const response = await fetch(`${API_URL}/api/faith/books`, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const data = await response.json();
        setHolyBooks(data.books || []);
        setErreurLivres(false);
      } else {
        setErreurLivres(true);
      }
    } catch (error) {
      console.error('Erreur lors du chargement des livres:', error);
      setErreurLivres(true);
    }
  };

  const submitNewBook = async () => {
    if (!newBook.title.trim()) { alert(tr("Le titre est obligatoire")); return; }
    setUploadingBook(true);
    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append('title', newBook.title.trim());
      formData.append('description', newBook.description.trim());
      formData.append('author', newBook.author.trim());
      formData.append('language', newBook.language);
      formData.append('category', newBook.category);
      if (bookPdfFile) formData.append('pdf', bookPdfFile);

      const response = await fetch(`${API_URL}/api/faith/books`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      if (response.ok) {
        alert(tr("Livre publié avec succès !"));
        setNewBook({ title: '', description: '', author: '', language: 'Français', category: 'Islam' });
        setBookPdfFile(null);
        setShowAddBookForm(false);
        loadHolyBooks();
      } else {
        const err = await response.json().catch(() => ({}));
        alert(trHors(err.message || 'Erreur lors de la publication'));
      }
    } catch {
      alert(tr("Erreur de connexion"));
    } finally {
      setUploadingBook(false);
    }
  };

  useEffect(() => {
    loadHolyBooks();
  }, []);

  return (
    <>
      <div className="space-y-6">
        <div className="bg-white rounded-lg shadow-sm p-6">
          <div className="flex justify-end items-center mb-4 flex-wrap gap-3">
            <button
              onClick={() => setShowAddBookForm(!showAddBookForm)}
              className="px-4 py-2 bg-yellow-600 hover:bg-yellow-700 text-white font-medium rounded-lg text-sm transition-colors"
            >
              {showAddBookForm ? tr("✕ Annuler") : tr("➕ Publier un livre / PDF")}
            </button>
          </div>

          <ErreurChargement visible={erreurLivres} onRetry={loadHolyBooks} />

          {/* Formulaire ajout livre / PDF */}
          {showAddBookForm && (
            <div className="mb-6 bg-yellow-50 border border-yellow-200 rounded-xl p-5 space-y-3">
              <h3 className="font-semibold text-yellow-900 text-base">{tr("Publier un livre ou un PDF")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Titre *")}</label>
                  <input type="text" value={newBook.title} onChange={e => setNewBook({...newBook, title: e.target.value})}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-yellow-500" placeholder={tr("Ex: Le Saint Coran")} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Auteur")}</label>
                  <input type="text" value={newBook.author} onChange={e => setNewBook({...newBook, author: e.target.value})}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-yellow-500" placeholder={tr("Ex: Révélation Divine")} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Catégorie")}</label>
                  <select value={newBook.category} onChange={e => setNewBook({...newBook, category: e.target.value})}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-yellow-500">
                    <option value="Islam">{tr("Islam")}</option>
                    <option value="Christianisme">{tr("Christianisme")}</option>
                    <option value="Judaïsme">{tr("Judaïsme")}</option>
                    <option value="Bouddhisme">{tr("Bouddhisme")}</option>
                    <option value="Hindouisme">{tr("Hindouisme")}</option>
                    <option value="Traditions Africaines">{tr("Traditions Africaines")}</option>
                    <option value="Autre">{tr("Autre")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Langue")}</label>
                  <select value={newBook.language} onChange={e => setNewBook({...newBook, language: e.target.value})}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-yellow-500">
                    <option value="Français">{tr("Français")}</option>
                    <option value="Arabe">{tr("Arabe")}</option>
                    <option value="Anglais">{tr("Anglais")}</option>
                    <option value="Peul">{tr("Peul")}</option>
                    <option value="Soussou">{tr("Soussou")}</option>
                    <option value="Malinké">{tr("Malinké")}</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Description")}</label>
                <textarea value={newBook.description} onChange={e => setNewBook({...newBook, description: e.target.value})}
                  rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-yellow-500" placeholder={tr("Décrivez ce livre...")} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">{tr("Fichier PDF (optionnel)")}</label>
                <input type="file" accept=".pdf,application/pdf" onChange={e => setBookPdfFile(e.target.files?.[0] || null)}
                  className="w-full text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-yellow-100 file:text-yellow-800 hover:file:bg-yellow-200" />
                {bookPdfFile && <p className="text-xs text-green-700 mt-1">📄 {bookPdfFile.name}</p>}
              </div>
              <button
                onClick={submitNewBook}
                disabled={uploadingBook || !newBook.title.trim()}
                className="px-6 py-2 bg-yellow-600 hover:bg-yellow-700 disabled:opacity-50 text-white font-medium rounded-lg text-sm transition-colors"
              >
                {uploadingBook ? tr("Publication...") : tr("✓ Publier le livre")}
              </button>
            </div>
          )}

          <div className="mb-4 p-4 bg-blue-50 rounded-lg border-l-4 border-blue-500">
            <p className="text-sm text-blue-800">
              <strong>{tr("💡 Réfléchissons ensemble :")}</strong>{" "}{tr("Prenez le temps de méditer sur les passages qui vous marquent dans chaque livre sacré. La réflexion nous aide à mieux comprendre et à grandir spirituellement.")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {holyBooks.map((book) => (
              <div key={book.id} className="border rounded-lg p-6 hover:shadow-md transition-shadow">
                <h3 className="text-xl font-semibold text-gray-900 mb-2">{book.title}</h3>
                <p className="text-gray-600 mb-4">{book.description}</p>

                <div className="space-y-2 mb-4">
                  <div className="flex items-center text-sm text-gray-600">
                    <span className="mr-2">✍️</span>
                    <span>{book.author}</span>
                  </div>
                  <div className="flex items-center text-sm text-gray-600">
                    <span className="mr-2">🌍</span>
                    <span>{book.language}</span>
                  </div>
                  <div className="flex items-center text-sm text-gray-600">
                    <span className="mr-2">📚</span>
                    <span>{book.category}</span>
                  </div>
                </div>

                <div className="flex flex-col space-y-2">
                  <div className="flex space-x-2">
                    <button
                      onClick={() => setSelectedBookForReading(book)}
                      className="flex-1 bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded-lg transition-colors text-sm"
                    >
                      {tr("📖 Lire")}
                    </button>
                    {book.pdfUrl && (
                      <a href={book.pdfUrl} target="_blank" rel="noopener noreferrer"
                        className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2 px-4 rounded-lg transition-colors text-sm text-center">
                        {tr("📥 PDF")}
                      </a>
                    )}
                  </div>
                  <button
                    onClick={() => {
                      setSelectedBookForReflexions(book);
                      setShowReflexionsModal(true);
                    }}
                    className="w-full bg-purple-600 hover:bg-purple-700 text-white py-2 px-4 rounded-lg transition-colors flex items-center justify-center gap-2 text-sm"
                  >
                    {tr("🤔 Réflexions")}
                  </button>
                </div>
              </div>
            ))}
            {holyBooks.length === 0 && (
              <div className="col-span-full text-center py-10 text-gray-500">
                <div className="text-5xl mb-3">📖</div>
                <p>{tr("Aucun livre disponible. Soyez le premier à publier un livre sacré.")}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal de lecture d'un livre */}
      {selectedBookForReading && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                📖 {selectedBookForReading.title}
              </h3>
              <button
                onClick={() => setSelectedBookForReading(null)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                x
              </button>
            </div>
            <p className="text-sm text-gray-500 mb-4">{selectedBookForReading.author}</p>
            <div className="prose max-w-none">
              {selectedBookForReading.content ? (
                <div className="whitespace-pre-wrap text-gray-700 leading-relaxed">
                  {selectedBookForReading.content}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <p>{tr("Le contenu de ce livre n'est pas encore disponible.")}</p>
                </div>
              )}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setSelectedBookForReading(null)}
                className="bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg transition-colors"
              >
                {tr("Fermer")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Réflexions pour un livre */}
      {showReflexionsModal && selectedBookForReflexions && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                {tr("🤔 Réflexions sur \"")}{selectedBookForReflexions.title}"
              </h3>
              <button
                onClick={() => {
                  setShowReflexionsModal(false);
                  setSelectedBookForReflexions(null);
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                x
              </button>
            </div>

            <div className="mb-4 p-4 bg-blue-50 rounded-lg border-l-4 border-blue-500">
              <p className="text-sm text-blue-800">
                <strong>{tr("💡 Invitation à la réflexion :")}</strong>{" "}{tr("Prenez le temps de méditer sur ces passages et points importants de ce livre sacré. Réfléchissez sur les passages qui vous marquent et notez vos pensées.")}
              </p>
            </div>

            <div className="space-y-4">
              {selectedBookForReflexions.reflexions ? (
                <div className="prose max-w-none">
                  <div className="whitespace-pre-wrap text-gray-700 leading-relaxed">
                    {selectedBookForReflexions.reflexions}
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <p className="mb-4">{tr("Aucune réflexion n'a encore été ajoutée pour ce livre.")}</p>
                  <p className="text-sm">{tr("Les réflexions vous aideront à méditer sur les passages importants et les enseignements de ce livre sacré.")}</p>
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => {
                  setShowReflexionsModal(false);
                  setSelectedBookForReflexions(null);
                }}
                className="bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg transition-colors"
              >
                {tr("Fermer")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

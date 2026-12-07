# Icônes de Moftal

Toutes les icônes de l'application et du site sont enregistrées ici, dans le projet.
Chaque page les prend dans ce dossier : ce sont les mêmes sur ordinateur,
téléphone et tablette, quel que soit l'appareil.

| Fichier | Contenu |
|---|---|
| `moftal-icones.woff2` | Les icônes en couleur (🏥 🛡️ ⚖️ 🏠 🎓 📰 🤝 🌳 …), plus de 3 600 dessins |
| `moftal-symboles.woff2` | Les petits symboles (✓ ✕ ★ ☆ ➤ ☰ ▶ ← → …) |
| `LICENCE-*.txt` | Licences libres de ces fichiers (usage gratuit, y compris commercial) |

## Comment ça marche

- `frontend/src/index.css` déclare la famille « Moftal Icones » et la met en tête
  de toutes les polices du site. Elle ne sert qu'aux icônes : lettres et chiffres
  gardent la police du texte.
- `frontend/index.html` charge ces fichiers dès l'ouverture ; ils restent en
  mémoire et marchent sans internet.
- Les documents imprimables (reçus, cartes, rapports) reçoivent aussi ces icônes
  (`frontend/src/utils/documentImprimable.ts`).
- Ce que l'appareil dessine lui-même (liste ouverte d'un menu déroulant, fenêtres
  d'alerte, notifications du téléphone) ne reçoit jamais d'icône :
  `frontend/src/utils/sansIcones.ts` les retire, le texte reste.

## Ajouter ou changer une icône

On écrit l'icône dans le code comme avant (ex. « 🤝 ») : son dessin vient
automatiquement de ce dossier. Pour une icône dessinée exprès (fichier SVG),
on la range ici, dans `frontend/public/icones/`.

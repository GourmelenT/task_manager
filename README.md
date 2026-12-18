# Mes tâches

Un carnet de tâches simple, gratuit et sans compte. Il s'ouvre dans le navigateur, sur ordinateur comme sur téléphone, et marche sans connexion.

## Démarrer

- **Sur ordinateur** : ouvre `index.html` dans ton navigateur. Rien à installer.
- **En ligne** : chaque envoi sur la branche `main` met le site à jour avec GitHub Pages.
- **Sur téléphone** : ouvre l'adresse du site, puis « Ajouter à l'écran d'accueil ».

## Noter une tâche

Écris comme tu parles, l'application comprend le reste :

| Tu écris | Elle comprend |
|---|---|
| `Appeler le dentiste demain à 14h` | la date et l'heure |
| `Sortir les poubelles tous les mardis` | la répétition |
| `Rendre le rapport avant vendredi !urgent` | la date et la priorité |
| `Acheter du filament #maison @léa` | la catégorie et la personne |

Tout peut aussi se choisir à la main sous le champ de saisie.

## Ce qu'on y trouve

- **Aujourd'hui** : les retards, le jour même et les 7 jours suivants
- **Toutes les tâches** : recherche, filtres et rangement
- **Tableau** : À faire, En cours, À revoir, Terminé
- **Calendrier** : vue du mois, on glisse une tâche d'un jour à l'autre
- **Notes du jour**, **Bilan** (imprimable ou en PDF) et **Archives** (après 30 jours)
- Dans la fiche d'une tâche : répétition, rappels, personnes, tâches à faire avant, fichiers joints, commentaires, historique
- **Réglages** : clair ou sombre, couleur de l'encre, taille du texte, catégories, personnes, sauvegarde

Chaque action peut être annulée pendant quelques secondes.

## Raccourcis clavier

`N` nouvelle tâche, `/` rechercher, `1` à `4` changer d'écran, `?` aide, `Échap` fermer.

## Les données

Elles restent dans le navigateur, sur l'appareil. Rien n'est envoyé ailleurs.

- Deux appareils ne partagent donc pas leurs tâches. Pour passer de l'un à l'autre : Réglages, « Télécharger une sauvegarde », puis « Importer un fichier ».
- Vider les données du navigateur efface les tâches : garde une sauvegarde de temps en temps.
- Les rappels n'arrivent que si l'application est ouverte. Un rappel manqué s'affiche à la visite suivante.
- Les tâches de l'ancienne version sont reprises au premier lancement, à la même adresse et dans le même navigateur.

## Les fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | La structure de la page et les icônes |
| `style.css` | L'apparence ; les couleurs sont au début |
| `core.js` | La logique : dates, saisie en français, répétitions, import et export |
| `script.js` | L'affichage et les interactions |
| `sw.js`, `manifest.webmanifest` | L'installation et le mode hors ligne |
| `tests.js` | Les tests de la logique : `node tests.js` |
| `fonts/`, `img/` | Les polices (licence OFL) et les icônes |

Aucune bibliothèque extérieure. Si tu ajoutes un fichier à la page, ajoute-le aussi à la liste de `sw.js`.

## Licence

Libre d'utilisation pour un usage personnel et éducatif. Icônes : Lucide (licence ISC).

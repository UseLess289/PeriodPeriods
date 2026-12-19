# 06 — Refaire le graphisme, la fluidité et la présentation des réglages

**Statut :** spécification en cours. **Bloqué par :** 01, 04, 05 ; coordonner avec 07.

**Résultat attendu :** une hiérarchie naturelle entre estimation, calendrier, statistiques et actions ; des contrôles de Réglages cohérents ; des interactions rapides et prévisibles sur téléphone. La direction visuelle s'inspire d'Apple Calendrier avec une palette rose pastel et deux thèmes, clair et sombre.

## Travail prévu

- Préparer une référence visuelle inspirée d'Apple Calendrier : grille et repères nets, tons roses pastel, hiérarchie sobre. Définir la palette des phases estimées une fois leur sens fixé ; réviser les tokens, typographies, espacements, contrastes et états dans les deux thèmes avant de styliser les écrans. Reprendre les principes demandés, sans copier des éléments graphiques propriétaires à l'identique.
- Présenter les entrées de Réglages avec un même langage de lignes : nom, valeur ou action, aide et état, plutôt que des styles divergents pour fichiers et préférences.
- Décrire les gestes ou transitions ressentis comme peu fluides, puis mesurer les parcours concernés sur un appareil représentatif avant d'attribuer une cause. La navigation, le sélecteur de date et le balayage du calendrier sont les premiers parcours à examiner.
- Garder les changements d'état immédiats et respecter `prefers-reduced-motion`. Vérifier la fenêtre d'ajout avec clavier mobile et zones de sécurité.

## Critères d'acceptation

- Une maquette décline cette direction en thèmes clair et sombre et fixe la composition, les couleurs et les états importants avant l'intégration.
- Les écrans restent utilisables à 320 px, en mode sombre, avec agrandissement du texte et contraste suffisant.
- Les parcours ciblés sont comparés avant/après ; aucune animation ne retarde une saisie ou masque un état.

**Fichiers concernés :** `src/index.css`, `src/App.tsx`, `src/features/settings/BackupSettingsView.tsx`, `src/features/calendar/PeriodCalendarView.tsx`, composants nouveaux des tickets 04 et 05.

**Tests :** contrôle visuel mobile et ordinateur, axe, parcours au clavier, thème sombre, `prefers-reduced-motion`, défilement et contrôle réel Safari/iPhone. Mesurer avant de conclure à un gain de performance.

## Règle visuelle du calendrier

**Plein = noté, pointillé = estimé.** Une case porte au plus une bande, un trait et un point.

- **Bande :** règles. Pleine pour un début, un jour jusqu'à une fin confirmée ou un jour de règles avec observation ; en pointillés pour les règles estimées et les jours couverts par la durée par défaut.
- **Trait pointillé rose :** règles possibles si elles arrivent plus tôt ou plus tard que la date estimée.
- **Traits colorés :** phases calculées. L'ovulation couvre toute sa fenêtre possible ; un cercle pointillé marque sa date centrale. Un dégradé relie deux phases calculées, jamais des règles notées.
- **Point :** symptômes ou flux notés.

La légende ne liste que les états visibles dans le mois. Toucher un jour, passé ou futur, donne sa signification en texte. L'interprétation d'une date vit dans `src/domain/calendar/describe-calendar-day.ts`.

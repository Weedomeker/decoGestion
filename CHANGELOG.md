# Changelog

## [2.10.0] - 2026-12-17

### Nouveautés
- **gamesys** : alerte a l'ajout d'un dossier annule dans Gamsys, ajout possible apres confirmation

## [2.9.0] - 2026-12-16

### Nouveautés
- **expo** : panneaux EXPO depuis les PDF des crea (logo modele d'exposition)

### Corrections
- **tauro** : position des mires arrondie vers le haut (overprint_error 252)
- **tauro** : envoi des mires depuis un fil d'execution a part
- **tauro** : mires sans adresse de rappel vers decoGestion

## [2.8.1] - 2026-12-02

### Nouveautés
- **bandes** : 10 mm de blanc en bout de bande d'encrage

## [2.8.0] - 2026-11-30

### Nouveautés
- **tauro** : mires techniques en tete de session et aux bascules de blanc

## [2.7.1] - 2026-11-27

### Corrections
- **tauro** : ne plus supprimer le dossier d'attente du jour

## [2.7.0] - 2026-11-27

### Nouveautés
- **tauro** : reprise du depot des PDF de session restes dans l'attente
- **tauro** : PDF de session deposes dans l'ordre d'impression via un dossier d'attente
- **jpg** : titre du JPG de session prefixe de la session et du n° d'ordre
- **file** : total d'ex. en pied de File, detail par plaque en infobulle
- **tauro** : teinte masse comptee dans les ex. d'une session

## [2.6.0] - 2026-11-26

### Nouveautés
- **file** : bandeau de progression fixe, un segment par job, calcul par poids, etapes et temps
- **impression** : bandes d'encrage sur les petits cotes, reperes et nom en noir pur
- **sticker** : etiquettes editables, modeles en base et miniature au choix
- **file** : onglets En attente / Traites dans la vue File
- **serveur** : arret propre sur Ctrl+C / SIGTERM
- **footer** : barre d'etat de l'atelier (disque, partages, CPU/RAM, bases) et raccourcis clavier
- **formulaire** : bandeau Ajouter avec resume de la selection
- **formulaire** : zone de recherche sur une ligne, resume et liste des dossiers repliable
- alerte dans la File apres un arret pendant un traitement (jobs retires a verifier / a rajouter)
- **tauro** : taille des sessions reglable dans l'apercu (Mat exactement N, Brillant min/max)
- **tauro** : apercu plus clair (part / reste dans la file / a verifier), motifs regroupes et blocages resumes
- **tauro** : boutons Lancer en session / hors session et apercu des sessions
- **tauro** : run_jobs en session / hors session (plan verifie, verrou, etiquettes dans l'ordre)
- **tauro** : depot exclusif sous le nom Tauro, journal, JPG prefixes dans l'ordre d'impression
- **tauro** : plan de lancement et apercu POST /tauro/plan
- **tauro** : journal des lancements Tauro (collection LancementTauro)
- **tauro** : noms decoGestion extraits (nomsJob) et adaptateur job -> ligne Tauro
- **tauro** : regles et lancement Tauro (copie du dossier session), mode hors session, cles multiples
- **sur-mesure** : imposition et decoupe automatiques depuis le PDF des crea

### Corrections
- **sur-mesure** : ordre des panneaux lu en marge du PDF, confirmation au moindre doute
- **stubs** : finition sur-mesure des stubs "A lancer" = vernis du texte client, sinon vide
- **sur-mesure** : finition Mat/Brillant ecrite a la production, rattrapage par le texte client
- **sur-mesure** : une page "_2ex" couvre deux lignes Gamesys de meme cote
- **sur-mesure** : multi-PDF, quantites, appariement, chutes i-cut, JPG avec blanc
- **durees** : affichage en s, min ou h partout, et erreurs eslint
- **historique** : date de production affichee, filtre Au inclusif, recherche differee
- **sticker** : suggestions par numero partiel, mise en page et listes deroulantes
- **apercus** : log du chemin PDF quand la reference manque
- **client** : reponses d'erreur dans l'etat serveur et les suggestions
- **recherche** : saisie echappee dans suggestions, lookup_visuel et ref_visuels
- **historique** : filtre echappe et construit dans le try
- **serveur** : /public ne sert plus que server/public
- **ui** : finitions apres relecture
- **ui** : menus ouverts au clavier places, ancrage par le bas vers le haut, etats actifs des boutons bascule
- **ui** : menus deroulants poses au-dessus de la page, jamais coupes
- jobs restes dans Redis retires au demarrage, journal Tauro resistant aux coupures MongoDB
- **tauro** : pages d'etiquettes dans l'ordre d'impression (le PDF retriait par n° de commande)
- **tauro** : nom des credences sans CRED/EAN/format cm, bascule Mat/Brillant visible, infos et n° lisibles dans l'apercu
- **tauro** : jour local du journal, garde de depot avant copie, apercu (relancer, libelle)
- **tauro** : apercu robuste aux reponses dans le desordre, finition conservee apres PLAN_CHANGE
- **tauro** : pas de diffusion running tardive, etiquettes hors session dans l'ordre de la file
- **tauro** : garde anti double depot en memoire, journal charge seulement pour Tauro
- **tauro** : validation finition/relancer, empreinte hors session, alerte finition

### Performances
- **historique** : export CSV en flux depuis un curseur Mongo

## [Non publié] - 2026-11-18

### Impression
- **bandes d'encrage** : case cochée par défaut, bandes noires et bleu foncé dans la chute des standards et des crédences, pour des repères et un nom nets sur les visuels clairs
- **repères et nom en noir pur** (100 % N) au lieu du noir RVB

### Étiquettes
- **onglet Sticker = éditeur d'étiquette** : aperçu A6 en direct, ajout de textes, champs automatiques (n° et exemplaire, ville, décor, référence, format, orientation…), pictos (flèches, attention, fragile, ne pas gerber, craint l'humidité…), logos et images importées (PNG/JPG), miniature, cadres et bandes ; déplacement et redimensionnement à la souris, annuler / rétablir
- **modèles nommés** : nouvelle étiquette vierge ou copie du modèle de l'enseigne, enregistrer, enregistrer sous, supprimer ; un modèle par défaut par enseigne, utilisé aussi par les étiquettes des jobs
- **miniature au choix** pour une étiquette : aperçu cherché par son nom (toutes enseignes) ou fichier PNG/JPG du poste, sans toucher au modèle
- **modèles standard** créés au premier démarrage, copies vectorielles des anciennes notices (LM, ECOM, CASTO, BRICO) ; l'ancienne notice PDF reste en secours

### Interface
- **nouvelle palette** : bleu acier, en-tête foncé, orange discret pour l'onglet actif et le champ en cours de saisie, version sombre revue
- **boutons et champs** : même hauteur et même arrondi partout, 4 sortes de boutons (principal, validation, danger, secondaire), cases à cocher et interrupteurs plus fins
- **menus déroulants** : ils s'affichent toujours en entier, au-dessus du tableau, même dans une petite fenêtre ou dans la configuration
- **Dossier API** : recherche et résumé sur une ligne (liste des dossiers repliable), prix sur la ligne du job, bandeau « Ajouter à la file » avec le nombre de jobs, de dossiers et le montant
- **File** : une ligne par job, colonnes alignées entre en attente et traités, boutons « Lancer » toujours visibles, suppression plus discrète
- **enseignes** : nom en couleur (LM, CASTO, ECOM, BRICO) au lieu des étiquettes, couleurs plus douces
- **barre d'état en bas de page** (remplace l'adresse) : espace libre sur la sortie et le temporaire (orange sous 20 Go, rouge sous 5 Go), partages LM, CASTO, BRICO, ECOM, TAURO et SM (✕ rouge et heure de coupure au survol), processeur et mémoire de l'appli (charge du poste au survol), Gamesys, base Mongo utilisée, badge DEV hors production, raccourcis clavier

## [2.5.7] - 2026-10-30

### Corrections
- **etiquettes** : numerotation par panneau, amalgame meme commande en 01/02 + 02/02 (au lieu de 01/01 + 01/01)
- **credences** : amalgame 255x60 + 300x60 en saisie manuelle, plaque agrandie a l'appairage

## [2.5.6] - 2026-10-30

### Corrections
- jobs - le statut pose (A imprimer, pk a coliser) l'est avec sa date dans statusDates, sinon decoGestion-API le vidait au save suivant

## [2.5.5] - 2026-10-30

### Corrections
- profils/kits - statut « pk à coliser » en minuscules, aligné sur la clé de config de decoGestion-API

## [2.5.4] - 2026-10-29

### Corrections
- **credences** : 2 ex dupliqués = 1 plaque, plus 2 plaques (4 panneaux)

## [2.5.3] - 2026-10-28

### Corrections
- **credences** : 2e partie jamais affichée en saisie manuelle CASTO
- **ui** : menus déroulants rognés au niveau du footer

## [2.5.2] - 2026-10-26

### Corrections
- **credences** : plaque en paysage comme les autres visuels, JPG en portrait

## [2.5.1] - 2026-10-20

### Corrections
- **queue** : connexion Redis forcée en IPv4, la file ne traitait plus rien

### Performances
- **jobs** : JPG des crédences en quelques secondes, aperçus fiabilisés

## [2.5.0] - 2026-10-20

### Nouveautés
- **logs** : logs plus lisibles et copiés dans MongoDB (collection logs)
- **ux** : modale de stock groupée et validation dossier sans modale
- **ux** : formulaire plus rapide, progression d'ajout et raccourcis clavier
- **dossier** : UX credences et lignes a corriger dans l'onglet dossier
- **credences** : complement stock pour les credences BRICO/CASTO 1 ex
- **jpg** : mise en page des JPG des jobs avec le nom du fichier en en-tete

### Corrections
- **queue** : jobs lourds relancés en parallèle (stalled) et étiquettes en double
- **session** : dossier PRINTSA du jour recalculé à chaque usage
- **ux** : changement de client, filtre sur-mesure, TM et avertissements conservent la saisie
- **dossier** : plaque Tauro englobante pour les formats Gamesys absents, refus add_job journalises

## [2.4.1] - 2026-10-16

### Corrections
- **pdf,logs** : les generateurs PDF remontent leurs erreurs, plus de double ecriture des logs en dev

## [2.4.0] - 2026-10-16

### Nouveautés
- **release** : commande npm run release (et --init)
- **version** : version, badge de mise à jour et fenêtre Quoi de neuf
- **version** : endpoints /version et /changelog, traçabilité app_commit
- **version** : build-info.json, state.app et alerte basée sur les releases GitHub
- **version** : lecture du CHANGELOG pour la fenêtre Quoi de neuf
- **release** : logique d'analyse des commits et rendu du CHANGELOG
- **version** : utilitaires compareVersions et bumpVersion
- **queue** : pilotage de la file de jobs depuis la JobsList
- **logs** : logs de démarrage plus lisibles
- **gamesys** : bascule automatiquement en Annulé les stubs A lancer annulés côté Gamesys
- **stickers** : trie les étiquettes par format sur la page — grands formats en haut
- **stock** : affiche les aliases dans la table Profils & Kits
- **stock** : script de migration fusion StockProfile aliases
- **stock** : recherche et réconciliation tiennent compte des aliases
- **stock** : upsertArticle ignore les refs déjà alias d'un canonique
- **stock** : ajoute le champ aliases au schéma StockProfile
- **sur-mesure** : finition = vernis Mat/Brillant (dos_imp_1_fac_p_1)
- **gamesys** : repli fc_references pour le magasin quand ff_livraison est vide
- **gamesys** : résout la référence stock par endv_orderline_seq_article
- **sur-mesure** : affiche le code compte pro dans l'Historique
- **sur-mesure** : stubs À lancer via le sync Gamesys + marqueur Historique
- **sur-mesure** : App.jsx — payloads, badge, filtre, merge key orientation/printFormat
- **sur-mesure** : buildRows consomme surMesureKind (filet teinte-masse) et porte les champs sur-mesure
- **sur-mesure** : jobsController persiste surMesure + comment 'Cote client' + colonne CSV
- **sur-mesure** : matchPrixVisuel/getPrixVisuel acceptent un orientation explicite
- **sur-mesure** : createJob accepte surMesureData
- **sur-mesure** : champs Deco surMesure/surMesureKind/orientation + hook skip Ref* pour visuel
- **sur-mesure** : propage les champs sur-mesure dans la payload /dossier-api
- **sur-mesure** : buildVisualReferences pose surMesure/deco/finition/format/orientation/printFormat
- **sur-mesure** : util pur de detection et parsing (surMesure.js)
- rattache a ECOM les commandes Gamesys sans prefixe enseigne via la famille catalogue
- support minimal du type client PRO + fiabilise le sync consommations Gamesys
- statut "PK a coliser" pour les stubs pkOnly + backfill mag dans decoLivraisonDates
- repli format/finition Gamesys direct + enrichir ConsommationCommande
- creer un stub Deco par sous-dossier visuel avec ref/format/mag/dibond/ex Gamesys
- associer chaque Deco a son sous-dossier Gamesys precis (bon article, bonne ligne)
- creer proactivement les Deco depuis Gamesys et enrichir les donnees de commande
- lancer un backfill automatique des prix/dates au demarrage du serveur
- peupler prixTotal sur les stubs pkOnly a partir de ConsommationCommande
- detailler le prix par visuel sur Deco et fiabiliser sa resolution
- peupler le prix (Gamesys endv_px_total) sur Deco et ConsommationCommande
- peupler dateLivraisonSouhaitee sur Deco et ajouter le backfill associe
- passer l'edition Profils & Kits en edition a la ligne
- ajouter onglet Profils & Kits avec CRUD et tri dans l'onglet References
- ajouter dates depart usine et livraison souhaitee a ConsommationCommande
- backfill historique + sync continue des consommations profils/kits Gamesys
- suivi production dossiers PK uniquement dans lm_commandes
- retour utilisateur détaillé pour la sauvegarde profils/kits en BDD
- gardes-fous filtrage PDF par enseigne (LM/CASTO/BRICO/ECOM)
- refonte résolution références Gamesys + optimisations démarrage
- appeler saveProfilsKits après chaque job traité
- service saveProfilsKits — persistance profils/kits depuis Gamesys
- ajouter les modèles StockArticle et ConsommationCommande
- navigateur de répertoires dans le panneau Configuration
- accès Bull Board depuis le popup ServerStatus + thème cohérent
- réordonner les sections du mode Manuel (client en premier)
- rendre le bouton submit sticky en mode Dossier
- ajouter bouton reset visible dans la barre d'onglets
- remplacer icônes PB/TM par toggle chips dans le tableau Dossier
- ajouter empty state en mode Dossier
- ajouter vue Historique avec filtres, pagination et export CSV
- ajouter GET /history/export — export CSV de l'historique
- ajouter pagination et filtres à GET /history
- Sprint 2 Task 2 — Vue Dashboard StatsView (recharts + cards + tableau)
- ajouter endpoint GET /stats?period=week|month|all
- Sprint 1 UX — skeleton, toasts, tooltips, stepper, preview duale, badge stock
- initialiser worker BullMQ et monter Bull Board /admin/queues
- migrer runJobs vers BullMQ — enqueue + waitUntilFinished, supprimer backup JSON
- créer queueService — Queue BullMQ, QueueEvents et factory initWorker
- ajouter BullMQ, ioredis, bull-board et infrastructure Redis Docker
- sécuriser les références visuelles + fix connexion MongoDB
- fuzzy search MongoDB en fallback + améliorations JPG/stickers/refs
- confirmation interactive --fix + script verifyAndFixFiles complet
- mode --fix et --dry-run avec applyFixes et fuzzy search Gamesys
- exporter REF_REGEX_BY_CLIENT depuis referencesCheckService
- intégration vérification Gamesys (ODBC) dans le rapport de cohérence références
- gestion CRUD des références visuels + vérification de cohérence disque/base
- hook SessionStart -- affiche le mode dev/prod au demarrage
- palette Stone chaud — fond beige, accent quasi-noir #292524
- CSS global — fond #f5f5f5, bordures adoucies, chips scrollables 74px
- PreviewDeco style C — image pleine largeur, fond #fafafa
- header-version V3 — 8px fantôme aligné bas
- CSS srv-status — icône, badge, tooltip sombre
- ServerStatus — icône serveur + badge + tooltip au survol
- badge de statut réseau sur les boutons clients (dot 6px)
- ServerStatus — dot animé + Popup de détail réseau
- App.jsx consomme healthData — bascule auto, onglet et boutons clients grisés si KO
- ServerStatus remonte healthData via onHealthChange, affiche clients réseau KO
- intègre checkNetworkPaths au démarrage et dans le check périodique
- inclut state.networkStatus (symlinks) dans /health
- service networkChecker — vérifie accès fs aux chemins réseau
- ajoute networkStatus au state initial
- indicateur statut serveur/MongoDB/ODBC dans le header
- React Error Boundary — capture les erreurs de rendu
- check périodique MongoDB + ODBC, broadcast WebSocket health
- middleware Express global (erreur, 404), process handlers et check ODBC démarrage
- MongoDB — événements connexion et retry (5 tentatives, 3s)
- ajouter endpoint GET /health avec état MongoDB et ODBC
- ODBC — ajouter checkOdbcConnection() et cache statut
- améliorer statusline avec limites de taux, contexte et infos complètes
- complétion manuelle 2e panneau crédence + robustesse symlink/erreurs
- bloquer soumission crédences BRICO/CASTO sans 2e panneau
- rejeter crédences BRICO/CASTO sans 2e visuel (400)

### Corrections
- **logs** : etiquette sans ref en info, cause du driver ODBC dans les erreurs SQL
- **jobs** : retente la sauvegarde Deco quand MongoDB est injoignable
- **jobs** : genere le PDF en local et ne le depose dans le hot folder qu'une fois le livrable valide
- **jobs** : reprend la Deco non lancee d'un job relance au lieu de creer un doublon
- **docs** : requete de suivi - exclut les sous-dossiers annules, plus les commandes cloturees
- **jobs** : évite les doublons MongoDB lors des retries BullMQ
- **version** : corrige les points mineurs de la revue du versioning
- **release** : annulation correcte d'un commit de release et build-info périmé ignoré
- **gamesys** : ne relie plus l'entête devis par endv_seq = dos_seq
- **pdf** : répare les flux de contenu Flate tronqués des PDF source
- **sync** : écrit le statut "annule" (convention prod) au lieu de "Annulé"
- **gamesys** : exclut les comptes internes magasin LM###M de l'extraction
- **sync** : vérifie les annulations des stubs PK sans sousDossiers
- **sync** : lance syncConsommationsHistorique une fois au démarrage
- **gamesys** : désactive reuseConnections sur le pool ODBC
- **gamesys** : ajoute un timeout natif ODBC par requête (SQL_ATTR_QUERY_TIMEOUT)
- **gamesys** : borne saveProfilsKits par un timeout pour éviter un blocage indéfini
- **test** : reconnecte Mongoose au démarrage de credences/jobExecution
- **test** : aligne le timeout du dossier CASTO 165675 sur celui de BRICO 164927
- **test** : force NODE_ENV=development sur les scripts de test
- **stock** : retire sparse inutile sur index aliases, renomme test trompeur
- **jobs** : un livrable PDF/JPG manquant fait échouer le job
- **gamesys** : getPool ne met plus en cache une promesse ODBC rejetée
- **sur-mesure** : parseSurMesureRefClient robuste au texte libre Gamesys
- **sur-mesure** : revue finale — revert hook skip, resserre signal B, parse endv_ref_client, clear selection filtre, +minors
- connexion ODBC dediee par candidat + reclamation de stub par ref
- poser un status explicite ("A imprimer"/"A lancer") au lieu de "" a la creation
- empecher claimStubOrCreate d'ecraser le stub d'un autre visuel
- ajouter une correspondance exacte fs_stock + fallback gencod pour les visuels
- convertir dibond au format cm attendu (au lieu du mm brut Gamesys)
- fusionner les visuels identiques dupliques en 1 ex au lieu de perdre les exemplaires
- corriger le calcul du prix par visuel Gamesys (backfill et flux live)
- respecter la finition Mat/Brillant lors de la resolution des references visuelles par model+format
- verifier le stock visuel en mode dossier et gerer les quantites partielles
- ne pas exiger le terme ANGLE pour les profilés classiques dans getProfileSearchTerms
- garantir un id unique par visuel dans normalizeDossierApiPayload
- corriger la resolution de reference Gamesys pour les profils/cornieres/kits
- corriger la recherche de reference stock pour les cornieres
- corriger la detection et la recuperation des consommations profils/kits Gamesys
- resoudre la reference visuelle par lookup MongoDB model+format
- supprimer le fallback NO CC dans la resolution de reference visuelle
- garder visibles les visuels sans reference + avertir en amont
- distinguer statut 'aucune reference trouvee' de 'aucun fichier local'
- matching PDF base uniquement sur les references Gamesys
- corriger le biais Mat dans la resolution des references visuelles Gamesys
- empêcher les doublons ConsommationCommande (upsert atomique + script de nettoyage)
- configuration ESLint/Prettier et nettoyage des erreurs de lint backend
- recherches de fichiers exclusivement via référence dans tout le pipeline
- résolution référence LM prioritaire dans enrichRowsWithMongoRef + filtrage refs 8 chiffres
- quantité par article (getQtyForArticle) + validation numCmd
- mapper codeArticle sur codeTarif dans upsertArticle
- corriger le deadlock ODBC dans buildDetail lors du chargement de dossiers avec plusieurs sous-dossiers
- priorité ref case-insensitive pour l'image des stickers + vue Sticker rapide
- aligner les options de production en flex-row horizontal
- rendre le filtre client case-insensitive dans buildHistoryFilter
- arrondir formatDuration en secondes entières (évite le floating point)
- corriger row.ville→mag, formatDuration en secondes et échapper regex buildHistoryFilter
- refactoriser le filtre MongoDB partagé et clarifier formatDate
- garder l'appel main() sous require.main === module dans verifyAndFixFiles
- limiter le spam Redis ECONNREFUSED — retryStrategy + error handler
- ajouter TTL 2h à waitUntilFinished + corriger message log runJobs
- queueService — accents logs, fallback cmd, commentaire connexions BullMQ
- trier les sous-dossiers par numéro décroissant + fallback U-prefix generateMiniatures
- findFirstRef accepte les refs Number et String en base MongoDB
- corrections mineures post-review — VITE_PROTOCOL, short-circuit ref, routes mortes
- 3 correctifs review finale branche audit
- uniformiser le retour de getConfig() — null uniquement
- remove HOST/PORT props from DossierAutocomplete, use API_BASE import
- utiliser path.join() pour les chemins au lieu de la concaténation
- supprimer le flag /g des regex BRICO/ECOM pour éviter les bugs de stateful regex
- corriger détection cross-client avec Promise.all (Task 6)
- correction mutation state immuable dans JobsList
- flag unavailable=true quand Gamesys est inaccessible
- protéger les accès null/undefined dans addJob et runJobs
- échapper les RegExp de recherche pour prévenir le ReDoS
- exclure profils et teinte masse de la comparaison Gamesys/MongoDB
- corrections UX — fallback Ville, confirmations destructives, accessibilite
- InfoStockModal stock prop — retrait isRequired (null valide à l'init)
- **deps** : migration vite 4 → 5 + plugin-react mis à jour
- **deps** : mise à jour des dépendances vulnérables (minor bumps)
- audit complet — bugs logiques, requêtes HTTP et nettoyage console.log
- alignement input/bouton Dossier API + simplification condition checkboxes
- boutons suppression dans le tableau + nettoyage colonnes File
- cohérence données, validation refs MongoDB et prodBlanc
- robustesse erreurs réseau, Gamesys et symlinks
- addJob — validation des champs obligatoires avant traitement
- audit securite et qualite - 14 correctifs
- ServerStatus — évite stale closure via useRef pour onHealthChange
- corriger le démarrage serveur — symlinks, génération JPG et connexion MongoDB

### Performances
- **startup** : enchaîne les tâches Gamesys dès la fin du démarrage
- **mongo** : index manquants (Deco, Ref*, StockProfile) + numCmd:0 autorisé
- paralléliser runJobs avec p-limit (concurrence 3) + extraire processJob
- paralléliser la recherche multi-modèles de référence
- ajout index MongoDB manquants (Stocks, Deco, Ref*, User)
- paralléliser les requêtes ODBC et ajouter un pool de connexions

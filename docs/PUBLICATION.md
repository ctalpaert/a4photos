# A4 Photos – préparation de la publication (phase 8)

Document de préparation établi le 27 décembre 2026 à partir de recherches sur les sources officielles de Google et d'un audit du dépôt. Rien n'a encore été modifié ni créé. Les exigences de Google changent souvent : la section « Non vérifié » liste ce qui n'a pas pu être contrôlé à la source.

## Chemin critique et calendrier

Trois attentes ne dépendent pas de toi et dictent le calendrier : (A) le test fermé Play (12 testeurs inscrits 14 jours d'affilée, puis examen de la demande de production, en général 7 jours ou moins) ; (B) la vérification OAuth du scope sensible, elle-même précédée de la vérification de l'image de marque (estimations Google, non garanties : 2 à 3 jours ouvrés pour la marque, 10 jours ouvrés pour le scope ; compte 2 à 4 semaines avec un aller-retour) ; (C) les vérifications du compte Play (identité, appareil, téléphone) si elles ne sont pas terminées. A et B avancent en parallèle : aucune règle de Google n'oblige à attendre l'approbation OAuth pour lancer le test fermé.

Attention au calendrier : le lundi 28 décembre 2026 ouvre la semaine du Nouvel An. Les examens de Google et les réponses des testeurs seront probablement plus lents jusqu'au 4 janvier. Les dates ci-dessous sont donc sans marge.

JOUR 1 (lundi 28 décembre), tout en parallèle
- Tu prends TOUTES les décisions « before-anything » (logo, identifiant d'application, nom de l'app, domaine, compte Google propriétaire du projet Cloud de production et adresse d'assistance, coordonnées publiques, statut commerçant, sauvegarde Android, affichage du compte et dialogue d'information, un ou deux projets Cloud, premier numéro de version).
- Tu lances ce qui a sa propre attente : contrôle des vérifications du compte Play (C), achat du domaine (DNS jusqu'à 48 h, certificat HTTPS ensuite), invitation d'une vingtaine de personnes.
- Tu demandes à l'ingénieur de committer l'état validé des phases 4 à 7 avant toute modification de la phase 8.

JOURS 1 À 3 (28-30 décembre)
- Dès que l'identifiant et le nom sont décidés (et modifiés dans le dépôt si l'identifiant change) : tu crées l'application dans la Play Console et tu lis la liste « Configurer votre application ». C'est elle qui dit ce qui est réellement exigé avant un test fermé ; on ajuste le plan tout de suite, pas une semaine plus tard.
- Tu crées le projet Google Cloud de production (API activée, écran de consentement « External », scope déclaré) : rien de cela ne dépend de Play.
- Boîte e-mail dédiée, puis vérification de l'e-mail de développeur dans Play ; Search Console ; clé d'envoi.
- Ingénieur : .gitignore, commit, suffixe d'identifiant pour le debug, sauvegarde Android, signature, script de release.
- Essai anticipé sans passer par Play : un build release signé avec la clé d'envoi, installé à la main sur le Pixel, avec un client OAuth Android « clé d'envoi » dans le projet de production. Il répond à deux inconnues (projet sans client Web ; même package dans deux projets) et permet de commencer la non-régression du build release.

DU 30 DÉCEMBRE AU 3 JANVIER ENVIRON
- Ingénieur : dialogue À propos, revue Google Photos, dialogue d'information, icônes si le logo change, pages statiques, lecture des exigences Play de février 2027.
- Toi : publication des deux pages (seulement une fois la sauvegarde Android exclue et testée), puis aussitôt : (1) « Contenu de l'application » dans Play, sauf la sécurité des données (la déclaration de public cible peut prendre jusqu'à 7 jours ou plus : elle démarre ici, pas après le premier bundle) ; (2) « Verify Branding » puis « Publish branding » dans le projet Cloud (2 à 3 jours ouvrés annoncés, donc résultat vers le 6-8 janvier).

VERS LE 4-5 JANVIER
- Premier bundle signé sur la piste de test INTERNE (ne compte pas pour les 14 jours), lecture des empreintes SHA-1 de la signature Play, création des clients OAuth Android correspondants, essai complet de la version installée depuis Play sur le Pixel et le Chromebook, lecture de la taille DEX et décision R8, sécurité des données, fiche minimale.

VERS LE 6-8 JANVIER, deux branches
- Branche OAuth : vidéo tournée avec la version de la piste interne, puis, une fois l'image de marque vérifiée et publiée, « Publish app » et envoi de la vérification. Réponse estimée entre le 22 janvier et début février.
- Branche Play : pays de la piste fermée, liste de testeurs, envoi de la version fermée à l'examen, de préférence juste après « Publish app » (sinon la note d'accès destinée aux examinateurs est différente). Durée de cet examen : non documentée, prévois jusqu'à 7 jours. Le lien d'inscription n'existe qu'une fois la version publiée : entre le 8 et le 15 janvier environ.

ENSUITE
- Les 14 jours démarrent quand le 12e testeur est inscrit (vise 15 à 20 inscrits). Si le 12e s'inscrit entre le 12 et le 18 janvier, la demande de production est possible entre le 26 janvier et le 1er février. Pendant ces 14 jours : relances à J7 et J13, journal des retours, au moins une mise à jour sur la piste fermée, captures tablette et Chromebook, captures françaises.
- Demande d'accès à la production : réponse en général sous 7 jours, soit entre le 2 et le 8 février. Puis version de production et son examen (quelques jours).

DATE RÉALISTE : au plus tôt vers le 5 février 2027 si chaque étape passe du premier coup malgré les fêtes et si les testeurs s'inscrivent en trois jours ; plus vraisemblablement entre le 10 et le 25 février 2027. Chaque testeur qui quitte le test et fait retomber le compteur sous 12, chaque refus (logo, domaine, vidéo, image de marque) ajoute une à deux semaines.

Échéances fixes pendant ce temps : déclaration commerçant / non-commerçant avant le 1er février 2027 ; exigences techniques Play datées de février 2027 (pages de 16 Ko : sans objet, aucun code natif ; optimisation du code : à lire dès la première semaine, car la mise à jour de la piste fermée et la version de production tombent en février).

Ce qui n'est PAS sur le chemin critique du test fermé : captures tablette 7 et 10 pouces et Chromebook, captures localisées, nettoyages du gabarit, icône monochrome, approbation OAuth (les testeurs peuvent utiliser Google Photos avant, avec un écran d'avertissement).

## Décisions à prendre

### Avant tout

**Logo : garder les quatre couleurs de Google ou changer de palette ?**

- Options : (a) Changer pour une ou deux couleurs à toi : une boucle d'approbation puis environ une demi-journée (une trentaine de fichiers d'icônes, favicons, puis icône 512, visuel 1024 x 500, logo 120). (b) Garder : aucun travail maintenant, mais risque de refus à l'examen Play (règle d'usurpation : icônes et titres qui laissent croire à un lien avec une autre entité, Google cité en exemple) et à la vérification de marque OAuth. La page de marque de Google pour ses partenaires dit de ne pas utiliser les couleurs de marque de Google, apps comprises, et ses règles protègent les « combinaisons de couleurs distinctives ». Un refus après le test fermé coûte de nouvelles icônes, une nouvelle fiche, une nouvelle vérification de marque et un nouveau cycle d'examen. Le nom contient déjà le mot générique « Photos » et l'app se connecte à Google Photos : les trois ensemble aggravent le risque.
- Recommandation : Changer la palette maintenant, avant de produire le moindre visuel. C'est la première décision de la phase 8. (Le fichier du logo n'a pas été ouvert ; le jugement repose sur la description du plan, et aucune page ne donne de critère de couleur.) Sources : https://partnermarketinghub.withgoogle.com/brands/google/branding-guidelines/how-to-show-googles-brand/ ; https://support.google.com/googleplay/android-developer/answer/9888374 (consultées le 2026-12-27).

**Identifiant d'application : garder io.github.a4photos pour toujours, ou le changer avant de créer l'app ?**

- Options : (a) Garder : rien à faire ; Play ne vérifie pas qu'un nom de package correspond à un domaine ; mais par convention il désigne le propriétaire du compte GitHub de ce nom, et ton dépôt est sous un compte personnel. (b) Changer pour l'inverse du domaine que tu achètes : 3 fichiers à modifier (15 minutes), nouveaux clients OAuth Android de debug, un nouvel essai sur le Pixel. Après la création de l'app dans la Play Console, l'identifiant est lié à ton compte et ne peut plus jamais changer.
- Recommandation : Si tu possèdes le compte ou l'organisation GitHub du nom correspondant, garde-le. Sinon, change-le maintenant pour l'inverse de ton domaine : c'est le seul moment où cela coûte un quart d'heure. La création de l'app est prévue au jour 1-2 : cette décision la précède.

**Nom de l'app et orthographe anglaise de la fiche**

- Options : Nom : « A4 Photos » seul, identique dans l'app, la fiche, les deux pages publiques, l'écran de consentement, la vidéo et le dialogue À propos ; ou un titre de fiche plus descriptif, différent du nom de l'app. Orthographe : américaine (la fiche est en-US) ou britannique.
- Recommandation : Un seul nom court, « A4 Photos », partout : tout écart entre le nom de l'app, de l'écran de consentement et de la vidéo peut être relevé par le vérificateur OAuth. Pas de variante de titre. Orthographe américaine dans la fiche en-US (les brouillons sont rédigés ainsi).

**Domaine et hébergement des deux pages publiques**

- Options : (a) Un domaine acheté (ordre de grandeur 10 à 20 CHF par an, de mémoire), vérifié par DNS dans la Search Console, pages servies gratuitement par un hébergeur statique : conforme à la règle OAuth « domaine vérifié qui t'appartient ». (b) Une adresse en github.io sans domaine : gratuite, mais la règle officielle exclut les plateformes tierces où la propriété du sous-domaine n'est pas prouvable, et deux témoignages de 2026 rapportent un refus. (c) Google Sites, réseau social, fiche Play : non valables.
- Recommandation : Option (a), dès le 28 décembre : le domaine est sur le chemin critique des deux côtés (politique publique exigée avant le test fermé, domaine vérifié avant la vérification de marque). Garde le domaine tant que l'app est publiée. Source : https://support.google.com/cloud/answer/13807376.

**Quel compte Google possède le projet Cloud de production, et quelle adresse apparaît comme e-mail d'assistance sur l'écran de consentement ?**

- Options : De mémoire (non vérifié), le champ « User support email » n'accepte que l'adresse du compte connecté ou un groupe Google que ce compte gère. (a) Ton compte Google actuel est propriétaire et ton adresse privée s'affiche sur l'écran de consentement. (b) Ton compte actuel reste propriétaire et tu crées un groupe Google que tu gères, dont l'adresse sert d'e-mail d'assistance ; tout reste sur un seul compte (Search Console, Play Console, « Verify ownership »). (c) Tu crées un compte Google pour la boîte dédiée et tu en fais le propriétaire du projet de production : c'est alors CE compte qui doit vérifier le domaine dans la Search Console, et « Verify ownership » demanderait de lui donner les droits Admin sur la Play Console.
- Recommandation : Regarde d'abord la liste déroulante de la page Branding le jour 1 (étape 9), avant la Search Console. Si la restriction est confirmée : option (b), qui évite d'afficher ton adresse privée sans multiplier les comptes ; à défaut (c). Créer un groupe ou un compte est ton geste. Si la liste accepte une adresse libre, saisis simplement la boîte dédiée.

**Coordonnées publiques : quelle adresse e-mail et quel nom de développeur ?**

- Options : (a) Une boîte dédiée (éventuellement sur ton nouveau domaine) utilisée partout : e-mail de développeur Play, contact de la fiche, politique. (b) Ton adresse privée, publiée à plusieurs endroits. Nom de développeur : ton nom ou un nom d'éditeur ; dans tous les cas ton nom légal et « Suisse » sont affichés par Google Play. Téléphone et site web de la fiche : facultatifs.
- Recommandation : Boîte dédiée ; nom + pays + e-mail dans la politique, pas d'adresse postale ni de téléphone. Si tu veux une certitude sur le droit suisse (suffisance de ces coordonnées sans adresse postale), une courte consultation ou la lecture des guides du PFPDT : non vérifié à une source primaire, ce n'est pas un avis juridique.

**Statut commerçant ou non-commerçant du compte Play**

- Options : (a) Non-commerçant : adresse et téléphone restent privés ; les utilisateurs de l'EEE et du Royaume-Uni voient que le droit de la consommation ne s'applique pas. (b) Commerçant : téléphone et adresse publiés, auto-certification et lien vers des conditions d'utilisation par app. Une déclaration fausse peut mener au retrait ; si tu monétises un jour, il faudra la changer.
- Recommandation : Non-commerçant, tant que l'app reste gratuite, sans publicité ni achats, et que c'est un loisir. C'est ton appréciation juridique, pas celle de Google. Avant le 1er février 2027. Source : https://support.google.com/googleplay/android-developer/answer/17594752.

**Sauvegarde Android (allowBackup) : la couper ou la garder ?**

- Options : (a) Tout exclure : allowBackup=false plus règles d'extraction (sauvegarde cloud et transfert d'appareil) plus règles pour Android 11 et antérieurs ; environ 1 heure avec un essai ; les phrases « reste sur votre appareil » et « désinstaller efface tout » deviennent vraies une fois l'essai fait ; sécurité des données et politique plus simples. L'utilisateur garde ses fichiers .a4p comme sauvegarde. (b) Garder : au-delà de 25 Mo par app, Android ne sauvegarde rien dans le cloud (cas normal avec des photos) ; en dessous, les photos partent dans la sauvegarde Google de l'utilisateur (chiffrée de bout en bout sur Android 9+ avec verrouillage d'écran) ; le transfert d'appareil copie tout. Il faut alors reformuler six textes : la phrase de l'app, la politique, la page d'accueil, la fiche, la justification OAuth et l'invitation (variantes entre crochets dans les brouillons). (c) allowBackup=false seul : ne garantit pas l'arrêt du transfert d'appareil à appareil chez certains fabricants.
- Recommandation : Option (a). À décider le jour 1 : elle fixe la tâche 5 du dépôt, la phrase de l'app, la variante de la politique et la page d'accueil publiées la première semaine. Aucun de ces textes n'est publié avant l'essai sur le Pixel. Source : https://developer.android.com/identity/data/autobackup.

**Afficher le compte Google connecté, et ajouter un dialogue d'information avant le consentement ?**

- Options : Compte connecté : (a) garder le seul scope Picker et expliquer au vérificateur que l'app ne demande aucune identité (minimisation) : rien à développer, risque d'un aller-retour si le vérificateur l'exige ; (b) l'afficher : demi-journée de développement, scopes ou connexion supplémentaires, écran de consentement, vidéo et tous les textes « ni nom ni e-mail » à refaire. Dialogue d'information : (c) l'ajouter (1 à 2 heures) pour satisfaire « information juste avant le consentement, avec geste affirmatif » ; (d) garder la seule phrase sous le bouton et accepter qu'un vérificateur puisse le demander.
- Recommandation : (a) et (c) : un seul scope, justifié dans le formulaire, plus le petit dialogue montré dans la vidéo. À décider le jour 1 : cela fixe les tâches 9 et 10 du dépôt, les phrases « jamais votre nom ni votre e-mail » des pages publiées la première semaine, et le build filmé. La consigne Google est d'afficher des informations sur le compte connecté et un chemin clair pour se déconnecter ; le second point est déjà en place. Sources : https://developers.google.com/photos/support/ux-guidelines (2026-12-04) ; https://developers.google.com/photos/support/api-policy (2026-12-02).

**Un ou deux projets Google Cloud ?**

- Options : (a) Deux projets, comme le demande la règle OAuth « projets séparés pour le test et la production » : le projet actuel reste le projet de développement (mode Testing, client Web localhost, client Android de debug avec le package suffixé) et un nouveau projet de production ne contient que les clients Android des empreintes Play ; aucun changement dans le code, la vidéo ne montre que le flux Android. Repose sur deux hypothèses testées au jour 2-3 (étape 12), avec leurs replis. (b) Un seul projet : il faut supprimer ou justifier les clients non prêts pour la production, et la vidéo doit montrer tous les clients, y compris le flux Web localhost.
- Recommandation : Option (a), variante « nouveau projet pour la production » (la règle est vérifiée ; la variante est une déduction, d'où l'essai anticipé). À décider le jour 1 puisque le projet est créé à l'étape 9. Source : https://developers.google.com/identity/protocols/oauth2/policies (5 août 2026).

**Premier numéro de version public (versionName)**

- Options : (a) 1.0.0 dès la piste interne, puis 1.0.1, 1.0.2 pendant le test. (b) 0.9.x pendant le test, 1.0.0 à la mise en production. Le versionCode, lui, part de 1 et augmente à chaque envoi quoi qu'il arrive.
- Recommandation : (a) : plus simple, et le numéro affiché dans le dialogue À propos est celui que les testeurs citeront. Sans effet sur l'examen.

### Avant le test fermé

**Google Photos pendant le test fermé : rester en mode « Testing » ou passer « En production » non vérifiée ?**

- Options : (a) Testing : seuls les comptes inscrits comme utilisateurs de test peuvent autoriser (100 max) ; tu saisis chaque adresse deux fois (Play et Cloud) ; l'autorisation expire 7 jours après le consentement, donc chaque testeur doit re-consentir pendant les 14 jours ; les examinateurs de Play ne pourraient pas utiliser le bouton (déduction, non vérifiée) et la note d'accès doit le dire ; tu ne peux pas demander la vérification dans ce statut. (b) En production non vérifiée : pas de liste, pas d'expiration, mais écran « application non validée » et plafond à vie de 100 nouveaux utilisateurs, non réinitialisable (chaque testeur et chaque examinateur qui autorise en consomme un) ; c'est de toute façon l'état obligatoire entre l'envoi de la vérification et l'approbation. (c) Attendre l'approbation OAuth avant d'inviter : zéro avertissement, mais 2 à 4 semaines de retard.
- Recommandation : Option (b) : « Publish app » et envoi de la vérification dès que l'image de marque est publiée, le site en ligne, la version signée par Play validée et la vidéo prête, puis envoi de la version fermée à l'examen juste après. Préviens les testeurs de l'écran d'avertissement. Si la vidéo n'est pas prête à temps, démarre quelques jours en (a), avec la note d'accès adaptée, plutôt que de retarder les 14 jours. Sources : https://support.google.com/cloud/answer/15549945 ; https://support.google.com/cloud/answer/13464323.

**Où ranger le keystore d'envoi et ses mots de passe ?**

- Options : (a) Dossier hors du dépôt sur le Mac + gestionnaire de mots de passe + une copie hors ligne. (b) Un seul exemplaire sur le Mac : en cas de perte, réinitialisation possible par Google mais sans délai annoncé, donc mises à jour bloquées entre-temps.
- Recommandation : Option (a), deux sauvegardes distinctes, jamais dans le dépôt ni dans une conversation.

**Public cible déclaré**

- Options : (a) 18 ans et plus uniquement, sans cocher la case qui restreint l'accès aux mineurs : déclaration la plus prudente, l'app n'est pas masquée ; un testeur avec un compte d'enfant supervisé pourrait être bloqué. (b) 13-15, 16-17 et 18+ : visible des adolescents, mais ces tranches « peuvent être considérées comme incluant des enfants dans certains pays ». (c) Une tranche de moins de 13 ans : déclenche les règles Familles, et les apps destinées aux enfants ne devraient pas utiliser les API de compte Google ; à éviter.
- Recommandation : Option (a). Garde des visuels sans imagerie enfantine. À trancher avant l'étape 14 (vers le 1er-3 janvier). Source : https://support.google.com/googleplay/android-developer/answer/9867159.

**Pays et régions**

- Options : Piste fermée : les pays où les comptes Play des testeurs sont enregistrés (obligatoire, sinon ils ne comptent pas). Production : (a) Suisse, France et quelques pays francophones et anglophones que tu peux suivre ; (b) tous les pays proposés.
- Recommandation : Piste fermée : Suisse + chaque pays relevé auprès des testeurs, avant d'envoyer le lien. Production : commence par une liste que tu maîtrises, élargis ensuite. Source : https://support.google.com/googleplay/android-developer/answer/7550024.

**La première fiche mentionne-t-elle les tablettes ? Et quelle version minimale d'Android ?**

- Options : Tablettes : (a) faire l'essai sur émulateurs 7 et 10 pouces avant d'envoyer la fiche, puis garder « tablettes » ; (b) retirer « tablettes » de la première fiche et faire l'essai pendant les 14 jours. minSdk : (c) garder 24, en sachant qu'Android 7 à 13 n'a jamais été essayé sur un appareil ; (d) le relever.
- Recommandation : (a) si l'essai tient en une heure avant l'envoi, sinon (b) : la description doit être exacte. (c) pour le test fermé : les testeurs avec d'anciens appareils te diront ce qui casse, et tu trancheras avant la production.

### Avant la production

**R8 (réduction du code) pour la production**

- Options : (a) Rester sans minification si la page Play sur l'optimisation du code et la taille DEX lue dans l'explorateur de bundle le permettent. (b) Activer R8 : non-régression complète sur les deux appareils, mise à jour de la piste fermée.
- Recommandation : Décider à l'étape 20, juste après le premier envoi interne, pas à la veille de la production : l'exigence est datée de février 2027 et n'est connue que par un résumé de recherche.

**Dépôt public : adresse e-mail et fichiers personnels**

- Options : (a) Remplacer l'adresse de front/package.json par la boîte dédiée et relire toi-même les scripts suivis par git pour y chercher des données personnelles ; (b) ne rien changer. Réécrire l'historique git est possible mais perturbant.
- Recommandation : (a), sans réécrire l'historique. Sans effet sur la publication.

## Tes étapes dans les consoles

### 1. Prendre toutes les décisions qui bloquent le reste

- Où : Chez toi, avant d'ouvrir une console
- Attente : Aucune attente ; 1 à 2 heures de réflexion.
- Source : Synthèse des quatre enquêtes ; règles citées dans chaque décision.

Dans la liste des décisions, tranche toutes celles marquées « before-anything » : palette du logo ; identifiant d'application définitif ; nom de l'app (un seul, identique partout) ; nom de domaine et hébergeur ; quel compte Google est propriétaire du projet Cloud de production et quelle adresse apparaît comme e-mail d'assistance ; adresse publique et nom de développeur ; statut commerçant ; sauvegarde Android ; affichage du compte connecté et dialogue d'information ; un ou deux projets Cloud ; premier numéro de version public. Note tes choix par écrit et donne-les à l'ingénieur : le travail du dépôt, les deux pages publiques et tous les textes en dépendent.

### 2. Demander à l'ingénieur de committer l'état validé des phases 4 à 7

- Où : Dans ta session de travail avec l'ingénieur
- Attente : 15 minutes.
- Source : Constat du dépôt (git log : dernier commit de fonctionnalité = phase 3).

Rien n'est committé depuis la phase 3, et la phase 8 va modifier le manifeste, les fichiers Gradle, les icônes et les traductions. Demande explicitement : d'abord le filet de sécurité .gitignore (tâche 1 du dépôt), puis un commit de l'état validé, puis un commit et une étiquette git pour chaque versionCode envoyé à Play, dès le premier envoi sur la piste interne. Sans cela, un bug signalé par un testeur ne peut pas être reproduit sur l'état exact qu'il a testé. C'est toi qui donnes l'ordre de committer ; l'ingénieur ne le fait pas de lui-même.

### 3. Vérifier l'état de ton compte développeur Play (identité, appareil, téléphone)

- Où : Play Console > Paramètres (Settings) > Compte de développeur > Détails du compte ; le libellé peut différer (par exemple « Gérer le compte > Détails du compte »)
- Attente : 15 minutes si tout est fait ; l'examen d'identité peut prendre plusieurs jours : à lancer le 28 décembre.
- Source : https://support.google.com/googleplay/android-developer/answer/10841920 et https://support.google.com/googleplay/android-developer/answer/13628312 (sans date de page, (c)2026, consultées le 2026-12-27)

Contrôle que chaque vérification est marquée terminée : identité (pièce officielle) ; nom et adresse légaux (ils viennent du profil de paiement Google et doivent correspondre exactement aux documents) ; e-mail et téléphone de contact (privés, code à usage unique) ; accès à un vrai appareil Android : installe l'application mobile « Play Console » sur le Pixel et suis la demande de vérification d'appareil. Le téléphone ne peut être vérifié qu'après l'identité et l'appareil. Pas de numéro D-U-N-S (réservé aux organisations). NE vérifie PAS encore l'e-mail de développeur (public) : il sera vérifié à l'étape 7, quand la boîte dédiée existera. Tant qu'une vérification manque, tu ne peux pas envoyer d'app à l'examen.

### 4. Déclarer ton statut commerçant / non-commerçant

- Où : Même page « Détails du compte », rubrique « À propos de vous » (About you) ; puis de nouveau dans le Contenu de l'application quand l'app existera
- Attente : 10 minutes. Échéance : 1er février 2027.
- Source : https://support.google.com/googleplay/android-developer/answer/17594752 (sans date de page, consultée le 2026-12-27) ; annonce du 29 octobre 2026 : https://support.google.com/googleplay/android-developer/answer/18100766

Vérifie si la déclaration a été faite à la création du compte en novembre 2026. Sinon fais-la avant le 1er février 2027 : après cette date, les mises à jour peuvent être bloquées et les apps retirées. Une app gratuite, sans publicité ni achats, faite comme loisir par un particulier correspond à la description de « non-commerçant » donnée par Google (Google précise que ce n'est pas un avis juridique ; une fausse déclaration peut mener au retrait). « Commerçant » sur un compte personnel : téléphone et adresse affichés publiquement. « Non-commerçant » : les utilisateurs de l'EEE et du Royaume-Uni sont informés que le droit de la consommation ne s'applique pas.

### 5. Acheter un nom de domaine et le brancher sur un hébergeur statique

- Où : Un bureau d'enregistrement de domaines, puis l'hébergeur statique choisi
- Attente : Achat : quelques minutes ; propagation DNS : jusqu'à 48 heures ; certificat HTTPS : jusqu'à une journée de plus.
- Source : https://support.google.com/cloud/answer/13807376 (sans date, (c)2026) ; https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification (mise à jour le 2026-11-18) ; https://support.google.com/googleplay/android-developer/answer/10144311

Obligatoire pour la vérification OAuth : la page d'accueil et la politique doivent être sur « un domaine vérifié qui t'appartient », pas sur une plateforme tierce où tu ne peux pas prouver la propriété du sous-domaine ; une fiche Play Store n'est pas une page d'accueil valable. Les deux pages sont sur le même domaine. Le domaine peut être servi gratuitement par un hébergeur statique (GitHub Pages avec domaine personnalisé, par exemple). Active HTTPS : l'émission du certificat par l'hébergeur vient après la propagation DNS et peut ajouter jusqu'à une journée (délai non vérifié). Les pages devront être publiques, sans connexion, sans blocage géographique, en HTML (pas de PDF). L'achat est ton geste : compte, paiement et mot de passe restent chez toi.

### 6. Recruter 15 à 20 testeurs dès maintenant

- Où : E-mail ou messagerie, avec le brouillon d'invitation (testerInviteFr / testerInviteEn)
- Attente : Plusieurs jours de relances, ralentis par les fêtes ; à démarrer le 28 décembre.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 et https://support.google.com/googleplay/android-developer/answer/9845334 (sans date de page, consultées le 2026-12-27)

Il en faut 12 inscrits en continu pendant 14 jours ; vise 15 à 20 pour absorber les abandons (un testeur qui quitte puis revient repart de zéro). Conditions à vérifier avec chacun, sinon tu perds des testeurs sans le voir : un compte Google PERSONNEL (les comptes et Chromebooks gérés par une école ou un employeur ne peuvent souvent ni rejoindre un test ni installer depuis Play : de mémoire, non vérifié) ; un compte d'adulte (un compte d'enfant supervisé peut être bloqué par un public cible 18+) ; un appareil sous Android 7 ou plus récent, ou un Chromebook. Pour chacun, note : l'adresse du compte Google de son appareil, le pays où son compte Google Play est enregistré, son appareil. Ne compte un testeur que lorsqu'il t'a confirmé que l'installation a marché. Ordre conseillé : famille et amis, collègues, club ou association, puis communautés où la demande est permise. Google regarde aussi « l'engagement » des testeurs sans dire comment : demande-leur d'utiliser vraiment l'app. Forme de la liste : un groupe Google (un seul lien, tu vois qui a rejoint ; les membres doivent rejoindre le groupe avant de s'inscrire ; avec l'écran OAuth « en production », tu n'as alors aucune liste d'adresses à tenir) ou une liste d'e-mails dans la Play Console (jusqu'à 2 000 adresses par liste).

### 7. Créer la boîte e-mail dédiée, puis vérifier l'e-mail de développeur dans Play

- Où : Ton fournisseur de messagerie (éventuellement sur le domaine de l'étape 5), puis Play Console > Détails du compte
- Attente : 30 minutes (après la propagation DNS si la boîte est sur ton domaine).
- Source : https://support.google.com/googleplay/android-developer/answer/13628312 ; https://support.google.com/googleplay/android-developer/answer/9859152 ; https://developers.google.com/identity/protocols/oauth2/policies (mise à jour le 5 août 2026)

Cette adresse sera publiée : e-mail de développeur Play, e-mail d'assistance de la fiche, contact de la politique de confidentialité, et si possible e-mail d'assistance de l'écran de consentement (voir l'étape 9 : ce dernier champ est peut-être limité). N'utilise pas ton adresse privée. Tu crées toi-même le compte et son mot de passe. Ensuite seulement, saisis cette adresse comme e-mail de développeur dans Play et valide le code à 6 chiffres ; la changer plus tard demande une nouvelle vérification. Vérifie aussi que les adresses de contact du projet Cloud sont des boîtes que tu lis tous les jours : les questions du vérificateur OAuth et les avis de suppression de clients y arrivent, et une question sans réponse arrête l'horloge. Ton nom légal, « Suisse » et l'e-mail de développeur seront publics sur Google Play quoi que tu écrives ; l'adresse postale ne l'est pas tant que tu ne monétises pas et restes non-commerçant.

### 8. Créer l'application dans la Play Console et lire sa liste de tâches

- Où : Play Console > Toutes les applications > Créer une application (Create app)
- Attente : 20 minutes.
- Source : https://support.google.com/googleplay/android-developer/answer/9859152 ; https://developer.android.com/developer-verification/guides/google-play-console ; https://developer.android.com/build/configure-app-module ; https://support.google.com/googleplay/android-developer/answer/14151465 (sans dates, consultées le 2026-12-27)

À faire dès le jour 1 ou 2 : cela ne dépend que de l'identifiant, du nom et des vérifications du compte, pas du travail de l'ingénieur. AVANT de cliquer : l'identifiant d'application doit être définitif (il est lié à ton compte et ne pourra plus jamais changer) ; s'il change, l'ingénieur modifie d'abord le dépôt. Champs : nom de l'app (30 caractères max, celui décidé à l'étape 1), langue par défaut Anglais (États-Unis) en-US, type Application (pas Jeu), Gratuite. Accepte les déclarations, dont la Signature d'application Play (par défaut : Google génère et garde la clé de signature, tu gardes la clé d'envoi). Cliquer « Créer » revient à accepter des conditions : lis-les. ENSUITE, tout de suite : ouvre le tableau de bord de l'app et recopie la liste « Configurer votre application » et ce qui est demandé pour « Tests fermés » (icône, visuel, captures exigés ou non à ce stade ; examen ou non de la version fermée). C'est le plus gros point non vérifié de ce plan : si la liste diffère, elle fait foi, et tu le dis à l'ingénieur. Vérifie aussi qu'aucune tâche « enregistrer le package » n'est en attente.

### 9. Créer le projet Google Cloud de production (sans les clients Android Play)

- Où : Console Google Cloud > Google Auth Platform (pages Branding, Audience, Data access)
- Attente : 30 minutes.
- Source : https://developers.google.com/identity/protocols/oauth2/policies (5 août 2026) ; https://support.google.com/cloud/answer/15549945 ; https://support.google.com/cloud/answer/15549049 (sans date, (c)2026)

Règle Google : des projets séparés pour le test et la production. Le projet actuel reste ton projet de développement en mode « Testing » (client Web localhost, client Android de debug). Avec le compte Google décidé à l'étape 1, crée un NOUVEAU projet. PREMIER GESTE : ouvre la page Branding et regarde ce que propose la liste « User support email ». De mémoire (non vérifié), elle ne propose que l'adresse du compte connecté ou un groupe Google que ce compte gère ; une boîte d'un autre fournisseur ne peut pas y être tapée. Selon ce que tu vois, applique la décision « compte propriétaire et adresse d'assistance » AVANT la vérification Search Console (étape 10), car c'est le compte propriétaire ou éditeur du projet qui doit vérifier le domaine. Puis : active l'API Photos Picker ; type d'utilisateurs « External » (jamais « Personal » : c'est définitif et limité à toi) ; page Data access : déclare exactement https://www.googleapis.com/auth/photospicker.mediaitems.readonly et vérifie qu'il est classé « sensible » et non « restreint » ; Audience > Test users : ajoute ton propre compte (le projet reste en « Testing » pour l'instant).

### 10. Vérifier le domaine dans la Search Console

- Où : Google Search Console, connecté avec le compte Google propriétaire ou éditeur du projet Cloud de production
- Attente : De quelques minutes à quelques heures après l'ajout du TXT.
- Source : https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification (2026-11-18) ; https://support.google.com/cloud/answer/13464321

Ajoute une propriété de type « Domaine » et valide-la par l'enregistrement DNS TXT que la Search Console t'indique (à coller chez ton bureau d'enregistrement). Si un autre compte Google fait la vérification, la console Cloud ne reconnaîtra pas le domaine.

### 11. Créer la clé d'envoi (upload key) et la mettre à l'abri

- Où : Terminal de ton Mac, dans un dossier HORS du dépôt (par exemple un dossier « keys » dans ton dossier personnel)
- Attente : 20 minutes.
- Source : https://support.google.com/googleplay/android-developer/answer/9842756 (sans date, consultée le 2026-12-27)

Commande type : keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000 (Play exige un keystore Java, RSA 2048 bits au minimum). Tu choisis toi-même deux mots de passe solides et tu les ranges dans ton gestionnaire de mots de passe ; ne les donne dans aucune conversation. Crée à côté un fichier keystore.properties (chemin, alias, mots de passe) que le build lira, lui aussi hors du dépôt. Fais deux copies de sauvegarde du .jks (gestionnaire de mots de passe + support hors ligne). Si tu perds cette clé, Google peut la réinitialiser (page Signature d'application Play > demander la réinitialisation de la clé d'importation), sans délai annoncé. Ne commite jamais le .jks, keystore.properties ni un mot de passe. Relève le SHA-1 de cette clé (keytool -list -v -keystore upload.jks) pour l'étape 12.

### 12. Essai anticipé : build release signé localement, sur le Pixel, sans Play

- Où : Console Cloud (projet de production) > Clients ; puis le Pixel branché
- Attente : 1 à 2 heures, court délai de propagation du client OAuth compris.
- Source : https://developer.android.com/identity/authorization (2025-10-27) ; https://support.google.com/cloud/answer/15549257 (sans date, (c)2026)

But : lever deux inconnues avant qu'elles ne coûtent une semaine, et faire tourner un build release pour la première fois. (1) Dans le projet de production, crée un client de type Android avec le nom de package de l'app et le SHA-1 de la clé d'envoi. (2) Enregistre tes documents en .a4p, puis désinstalle la version de debug du Pixel (une app signée avec un autre certificat ne peut pas remplacer l'ancienne ; la désinstallation efface l'enregistrement automatique). (3) L'ingénieur installe le build release signé avec la clé d'envoi. (4) Lance « Add from Google Photos ». Si cela marche : un projet sans client Web suffit, et le même package peut exister dans deux projets. Solutions de repli, à appliquer tout de suite sinon : (i) si un client Web est exigé, ajoutes-en un au projet de production et accepte que la vidéo doive le montrer ou le justifier, et corrige la phrase « only Android OAuth clients » de la justification ; (ii) si la création du client est refusée parce que le package existe déjà ailleurs, supprime le client de debug du projet de développement et recrée-le avec le package suffixé (tâche 4 du dépôt). Commence ensuite la non-régression de la phase 7 sur ce build.

### 13. Publier la page d'accueil et la politique de confidentialité

- Où : Ton hébergeur statique, sur le domaine vérifié
- Attente : 1 heure une fois les textes prêts et le certificat HTTPS actif.
- Source : https://support.google.com/googleplay/android-developer/answer/10144311 ; https://developers.google.com/photos/support/api-policy (mise à jour le 2026-12-02) ; https://developers.google.com/terms/api-services-user-data-policy (mise à jour le 15 février 2024) ; https://support.google.com/cloud/answer/13807376

CONDITION : ne publie aucun de ces textes avant que l'exclusion de la sauvegarde Android (tâche 5 du dépôt) soit faite ET testée sur le Pixel, et que l'ingénieur ait vérifié ce que « retirer une photo » et « nouveau document » suppriment réellement (tâche 16) : les phrases « reste sur votre appareil », « désinstaller efface tout » et la section suppression en dépendent. Si tu gardes la sauvegarde (option b), six textes sont à reformuler : les variantes sont entre crochets dans les brouillons. L'ingénieur prépare les pages à partir des brouillons ; tu remplis les champs entre crochets (nom, e-mail, hébergeur, date, URL), tu retires les crochets d'instructions, tu publies. La version anglaise est celle à déclarer dans les consoles ; la française est liée depuis l'anglaise et inversement. La page d'accueil lie la politique avec exactement la même URL que celle de l'écran de consentement. Le jour de la publication, recopie les deux phrases « Limited Use » depuis la page de Google (en anglais, y compris sur les pages françaises). N'ajoute le lien Google Play qu'une fois la fiche en ligne. Publier une page publique est ton geste.

### 14. Remplir le Contenu de l'application, sauf la sécurité des données

- Où : Play Console > Règles et programmes > Contenu de l'application (Policy and programs > App content), et la liste de tâches du tableau de bord
- Attente : 45 minutes. L'examen du public cible peut prendre jusqu'à 7 jours ou plus.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/googleplay/android-developer/answer/9859455 ; https://support.google.com/googleplay/android-developer/answer/9867159 ; https://support.google.com/googleplay/android-developer/answer/13849271 ; https://support.google.com/googleplay/android-developer/answer/17594752

À faire dès que l'URL de la politique est en ligne, sans attendre de bundle : la déclaration de public cible a son propre examen. Dans l'ordre : (1) Politique de confidentialité : l'URL anglaise. (2) Annonces : Non. (3) Accès à l'application : toutes les fonctions sont accessibles sans identifiants fournis par toi. Note en anglais, selon le statut OAuth AU MOMENT où tu envoies la version fermée. Si le projet est « In production » : « All features work without any login. The optional Add from Google Photos feature opens Google's own authorization and photo picker with the reviewer's own Google account; no credentials are provided by the developer. » S'il est encore en « Testing » : « All features work without any login. Google Photos import is temporarily limited to listed test accounts pending Google OAuth verification; all other features work without it. » Mets la note à jour quand le statut change. (4) Classification du contenu : questionnaire IARC, réponds honnêtement (pas de violence, pas d'échanges entre utilisateurs, pas d'achats). (5) Public cible : selon ta décision ; aucune tranche de moins de 13 ans ; exige que (1) à (3) soient remplis. (6) Fonctionnalités financières : aucune (à déclarer même sur une piste de test). (7) Applications de santé : aucune fonction de santé. (8) Si la console les pose : application gouvernementale Non, actualités Non, identifiant publicitaire Non. (9) Statut commerçant au niveau de l'app, cohérent avec l'étape 4. Aucun formulaire d'autorisations sensibles ni de service de premier plan. La sécurité des données attend l'étape 21.

### 15. Faire vérifier et publier l'image de marque OAuth

- Où : Console Google Cloud (projet de production) > Google Auth Platform > Branding
- Attente : Contrôle automatique : en général quelques minutes ; estimation Google : 2 à 3 jours ouvrés.
- Source : https://support.google.com/cloud/answer/15549049 ; https://support.google.com/cloud/answer/13463817 (sans date, (c)2026) ; https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification (2026-11-18)

Dès que les deux pages sont en ligne et que le logo est définitif (vers le 1er-3 janvier), sans attendre Play. Nom de l'app identique à celui de l'app et de la future vidéo ; logo carré 120 x 120 px (JPG, PNG ou BMP, 1 Mo max) tiré du logo définitif ; e-mail d'assistance selon ce que la liste permet (étape 9) ; page d'accueil et politique = les deux URL du domaine vérifié ; domaine autorisé = ton domaine. Clique « Verify Branding », puis « Publish branding » (un résultat conforme non publié n'est valable que 7 jours). Après cela, tout changement de nom, de logo ou d'URL crée un nouveau brouillon à refaire vérifier, et l'image de marque ne peut pas être modifiée pendant la vérification des données : tout doit être figé avant. L'image de marque doit être vérifiée et publiée avant de pouvoir envoyer la vérification du scope (étape 24). Qu'on puisse lancer « Verify Branding » alors que le projet est encore en « Testing » n'est pas vérifié : si le bouton est absent, note-le et fais cette étape juste après « Publish app ».

### 16. Envoyer le premier bundle sur la piste de test INTERNE

- Où : Play Console > Tester et publier > Tests > Tests internes (Internal testing) > Créer une release
- Attente : La release interne est disponible presque tout de suite ; le lien peut mettre quelques heures.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/googleplay/android-developer/answer/9845334 ; https://developer.android.com/studio/publish/versioning (sans dates, consultées le 2026-12-27)

Importe le fichier .aab signé produit par le script de release de l'ingénieur (versionCode 1 convient pour le premier envoi ; chaque envoi suivant doit avoir un versionCode strictement supérieur). L'ingénieur committe et étiquette cet état. Ajoute ton propre compte Google dans la liste des testeurs internes, enregistre, publie la release interne, puis ouvre le lien d'inscription sur le Pixel et le Chromebook. Avant d'installer : enregistre tes documents en .a4p puis désinstalle toute version signée autrement (build de debug sans suffixe, build release local de l'étape 12). Grâce au suffixe d'identifiant du debug (tâche 4), une version de debug pourra ensuite cohabiter avec la version Play. La piste interne ne demande pas la configuration complète et ne compte pas pour les 12 testeurs / 14 jours.

### 17. Relever les empreintes de la clé de signature Play

- Où : Play Console > Protégé par Play > Distribution Play Store > Signature d'application Play (Protected with Play > Play Store distribution > Play app signing), section « Clé de signature de l'application »
- Attente : 5 minutes.
- Source : https://support.google.com/googleplay/android-developer/answer/9842756 (sans date, consultée le 2026-12-27)

Les nouvelles apps sont inscrites d'office dans la signature hybride : la page indique trois clés et demande d'enregistrer l'empreinte de chacune chez les fournisseurs d'API. Copie chaque SHA-1 affiché dans cette section (pas seulement celui de la clé d'importation). Si une clé n'a pas d'empreinte SHA-1 affichée, note-le et signale-le à l'ingénieur avant d'inviter des testeurs.

### 18. Créer les clients OAuth Android de la signature Play

- Où : Console Google Cloud (projet de production) > Google Auth Platform > Clients
- Attente : 20 minutes, puis un court délai de propagation.
- Source : https://developer.android.com/identity/authorization (2025-10-27) ; https://support.google.com/cloud/answer/15549257 ; https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification (2026-11-18)

Crée un client de type Android par SHA-1 relevé à l'étape 17, avec le nom de package de l'app. Garde le client « clé d'envoi » de l'étape 12 seulement si tu continues à installer des builds release à la main ; sinon supprime-le avant d'envoyer la vérification (le projet ne doit contenir que des clients prêts pour la production). Sur chaque client Android, « Verify ownership » est facultatif ; il demande les droits Admin sur la Play Console pour le compte connecté et le même package + SHA-1.

### 19. Essayer la version installée depuis Play, sur les deux appareils, et relire la fiche ligne à ligne

- Où : Pixel et Chromebook, app installée par le lien de la piste interne
- Attente : Une demi-journée.
- Source : https://developer.android.com/identity/authorization ; https://support.google.com/googleplay/android-developer/answer/9898842 ; https://developer.android.com/docs/quality-guidelines/adaptive-app-quality/tier-3 ; dépôt : /Users/ced/Documents/GitHub/a4photos/front/README.md lignes 44-47

Toutes les validations des phases 1 à 7 ont été faites sur des builds de debug. Refais avec l'ingénieur la liste de non-régression de la phase 7 en entier : photos de l'appareil, Google Photos (dialogue d'information, autorisation, choix, import, déconnexion), texte, enregistrer et rouvrir un .a4p, export PDF, impression, redimensionnement de la fenêtre sur le Chromebook, écran partagé sur le Pixel, geste retour, clavier et souris. Vérifie que le bouton « Photo de test » n'apparaît pas et que le lien « Politique de confidentialité » du dialogue À propos ouvre la bonne page. Si Google Photos échoue avec le statut 10, une empreinte manque ou le package est faux : reviens à l'étape 18. Teste les deux appareils, car ils peuvent recevoir des signatures différentes. EN PLUS : prends les brouillons listingEn et listingFr et coche chaque puce sur l'app réelle (trois polices, couleur, gras, italique, grille, repère de 5 mm, premier plan, recadrage, export à 300 ppp, plusieurs pages) ; vérifie « le reste fonctionne hors ligne » en mode avion ; note le chemin de menu Android exact pour effacer les données sur chaque appareil. Supprime ou corrige toute phrase qui n'est pas vraie.

### 20. Lire les contrôles automatiques et décider R8

- Où : Play Console : Rapport de pré-lancement ; Couverture et appareils > Catalogue d'appareils ; Explorateur d'app bundle
- Attente : 30 minutes, une heure après l'envoi.
- Source : https://support.google.com/googleplay/android-developer/answer/9842757 ; https://developer.android.com/develop/devices/chromeos/learn/manifest ; https://support.google.com/googleplay/android-developer/answer/17492799 (page connue seulement par un résumé de recherche, à ouvrir) ; https://developer.android.com/guide/practices/page-sizes

Rapport de pré-lancement (en général dans l'heure) : transmets les plantages et remarques d'accessibilité à l'ingénieur ; ce sont des avertissements, pas des blocages ; règle les langues du rapport sur anglais et français. Catalogue d'appareils : filtre sur Chromebook et tablette et vérifie « Compatible ». Explorateur de bundle : vérifie avec l'ingénieur que la seule autorisation est INTERNET (plus l'autorisation interne DYNAMIC_RECEIVER ; pas d'AD_ID), qu'il n'y a aucun dossier lib/, et lis la TAILLE DU CODE DEX. Avec cette taille et la lecture des exigences Play de février 2027 (tâche 18 du dépôt), décidez maintenant si R8 doit être activé : l'activer demande une non-régression complète, donc pas à la veille de la production.

### 21. Remplir la sécurité des données

- Où : Play Console > Contenu de l'application > Sécurité des données (Data safety)
- Attente : 20 minutes.
- Source : https://support.google.com/googleplay/android-developer/answer/10787469 (dernière entrée du journal : 5 décembre 2023) ; https://developers.google.com/android/guides/play-data-disclosure

Après deux contrôles : l'ingénieur a cherché la déclaration de données de play-services-auth (tâche 17 du dépôt) et tu as regardé l'index des SDK de la Play Console ; la liste des autorisations du bundle release est confirmée (étape 20). Réponses : voir le brouillon dataSafety. Obligatoire aussi pour une piste fermée ; seule la piste interne en est dispensée. Vérifie la cohérence avec la politique publiée.

### 22. Créer la fiche Play minimale (anglais), puis la traduction française

- Où : Play Console > Développer > Présence sur le Play Store > Fiche principale (Store presence > Main store listing), puis Traductions
- Attente : 1 à 2 heures une fois l'icône, le visuel et deux captures produits.
- Source : https://support.google.com/googleplay/android-developer/answer/9866151 ; https://support.google.com/googleplay/android-developer/answer/9859152 ; https://support.google.com/googleplay/android-developer/answer/9898842 ; https://support.google.com/googleplay/android-developer/answer/9888374 ; https://developers.google.com/photos/support/ux-guidelines (2026-12-04)

Minimum pour publier une fiche : nom, description courte (80 caractères max), description complète (4 000 max), icône 512 x 512 PNG 32 bits (carré plein, sans coins arrondis ni ombre, 1024 Ko max), visuel de présentation 1024 x 500 (JPEG ou PNG 24 bits sans transparence), au moins 2 captures d'écran, catégorie, e-mail de contact (public). Si le logo change, compte une boucle d'approbation avec l'ingénieur avant que l'icône et le visuel existent. Colle listingEn (corrigé à l'étape 19) ; ajoute fr-FR avec listingFr (sans traduction, Play peut afficher une traduction automatique). Ne garde le mot « tablettes » que si l'essai sur émulateur de tablette (tâche 22 du dépôt) a été fait ; sinon retire-le de la première fiche. Captures de téléphone : 2 à 8, chaque côté entre 320 et 3 840 px, grand côté au plus 2,3 fois le petit, 8 Mo max ; prises sur la version release, sans visages, sans adresse e-mail, sans la page du sélecteur ni l'écran de consentement de Google, barre d'état propre. Pas de « Google » dans le titre, la description courte, le nom de développeur, l'icône ou le visuel ; pas d'icône Google Photos dans les visuels. Les jeux tablette 7 pouces, 10 pouces et Chromebook (4 captures minimum chacun SI tu en fournis, 1 080 à 7 680 px, 16:9 ou 9:16) sont facultatifs : pendant les 14 jours.

### 23. Tourner la vidéo de démonstration OAuth

- Où : Pixel avec la version installée depuis la piste interne, langue de l'appareil en anglais ; puis YouTube en « Non répertoriée »
- Attente : Environ 2 heures.
- Source : https://support.google.com/cloud/answer/13804565 ; https://support.google.com/cloud/answer/15549135 ; https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification (2026-11-18)

La version filmée doit être celle validée à l'étape 19, avec le dialogue d'information si tu l'as décidé. Avant de filmer : retire l'accès de l'app sur la page des autorisations de ton compte Google pour que le premier consentement s'affiche. À montrer, dans l'ordre : l'app et son nom, la phrase d'information et le dialogue, l'appui sur « Add from Google Photos », l'écran de consentement complet en anglais avec exactement le scope demandé, le choix de photos dans Google Photos, les photos qui arrivent sur la page A4, puis « Disconnect ». Ensuite montre la page Clients de la console Cloud avec les clients Android (nom de package et SHA-1) et dis, à voix haute ou en sous-titre, que la feuille de consentement Android n'a pas de barre d'adresse et que le client est donc montré sur la page Clients. Ne compte pas sur une dispense : c'est une présentation de remplacement, pas une règle. La vidéo doit couvrir tous les clients OAuth du projet : si l'étape 12 t'a obligé à ajouter un client Web, montre-le ou explique-le. Mets la vidéo en ligne toi-même en « Non répertoriée » et vérifie que le lien s'ouvre sans connexion.

### 24. Passer « En production » et envoyer la vérification OAuth

- Où : Console Google Cloud (projet de production) > Audience > Publish app, puis Verification centre
- Attente : Estimation Google : 10 jours ouvrés, non garantie. Planifie 2 à 4 semaines.
- Source : https://support.google.com/cloud/answer/13461325 ; https://support.google.com/cloud/answer/13463817 ; https://support.google.com/cloud/answer/15549945 ; https://support.google.com/cloud/answer/7454865 ; https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification (2026-11-18)

Conditions : image de marque vérifiée et publiée (étape 15) ; vidéo en ligne ; exclusion de la sauvegarde testée (la justification dit « stored only on the user's device ») ; projet ne contenant que des clients prêts pour la production. La vérification ne peut être demandée qu'avec le statut « In production ». Clique « Publish app », puis « Prepare for verification » : colle la justification du scope (brouillon scopeJustification, adapté au résultat de l'étape 12), le lien de la vidéo, et envoie. Entre ce clic et l'approbation, l'app est « en production, non vérifiée » : n'importe quel compte Google peut autoriser, mais voit l'écran « application non validée », et un plafond de 100 nouveaux utilisateurs sur toute la vie du projet s'applique (non réinitialisable) : chaque testeur, et chaque examinateur de Play qui essaierait le bouton, en consomme un. Lis ta boîte chaque jour : l'horloge s'arrête quand Google attend ta réponse. En cas de refus, l'accès au scope non approuvé s'arrête et il faut renvoyer. Pas d'évaluation de sécurité CASA ni de frais à prévoir pour un scope sensible sans serveur (Google se réserve le droit d'en demander une plus tard).

### 25. Créer la piste de test fermé et envoyer la version à l'examen

- Où : Play Console > Tester et publier > Tests > Tests fermés (Closed testing) > Gérer la piste
- Attente : Examen de la première version fermée : durée non documentée, prévois jusqu'à 7 jours. Le lien d'inscription n'existe qu'une fois la version « Publiée » et peut mettre quelques heures à fonctionner.
- Source : https://support.google.com/googleplay/android-developer/answer/7550024 ; https://support.google.com/googleplay/android-developer/answer/9845334 ; https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/cloud/answer/15549945 (sans dates, consultées le 2026-12-27)

De préférence juste après « Publish app » (étape 24), pour que la note d'accès « reviewer's own Google account » soit vraie ; si la vidéo retarde tout, envoie quand même, avec la note « limited to listed test accounts », plutôt que de retarder les 14 jours. (1) Onglet Pays / régions : ajoute chaque pays où le compte Play d'un testeur est enregistré (Suisse, France, etc.) ; le ciblage dépend du pays du compte Play, pas du lieu où se trouve la personne ; un testeur hors liste voit « application non disponible » et ne compte pas. (2) Onglet Testeurs : ta liste d'e-mails ou ton groupe Google ; adresse ou URL de commentaires (obligatoire, affichée sur la page d'inscription) : ta boîte dédiée. (3) Crée la release en promouvant la version validée sur la piste interne (ou un nouveau bundle avec un versionCode supérieur) ; notes de version : 500 caractères max par langue. (4) Envoie à l'examen. Si le projet OAuth est encore en « Testing » à ce moment, ajoute aussi chaque testeur dans Audience > Test users (100 max), sinon Google Photos leur sera refusé, et leur accord expirera au bout de 7 jours.

### 26. Envoyer le lien d'inscription et suivre le compteur

- Où : E-mail aux testeurs ; Play Console > Tests fermés et tableau de bord de l'app
- Attente : 14 jours consécutifs après la 12e inscription.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/googleplay/android-developer/answer/9845334

Chaque testeur ouvre le lien avec le compte Google de son appareil, accepte le test, installe depuis Play (l'app n'apparaît pas dans la recherche). Dis-leur ce qu'il faut essayer : une photo de l'appareil, une photo de Google Photos, une page, un PDF ou une impression, deux lignes de retour. Préviens-les de l'écran d'avertissement Google. Demande à chacun de confirmer que l'installation a marché. Note la date à laquelle le 12e est inscrit : les 14 jours partent de là, et chacun des 12 doit rester inscrit sans interruption.

### 27. Pendant les 14 jours : animer le test et compléter la fiche

- Où : E-mail et Play Console
- Attente : Tout se passe pendant l'attente des 14 jours.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/googleplay/android-developer/answer/9866151

Tiens un journal simple : qui a dit quoi, quand, et ce que tu as changé (ces notes servent à répondre au questionnaire de Google ; tu les supprimes après la publication, comme promis). Relance à J7 et J13. Publie au moins une mise à jour sur la piste fermée en réponse aux retours (versionCode 2 ou plus, commit et étiquette) : valide-la d'abord par la piste interne ; le développement courant se fait sur la version de debug suffixée, sans toucher à la version Play de tes appareils. Ajoute les captures tablette 7 pouces, 10 pouces et Chromebook (Chromebook : fenêtre en 16:9 ou image recadrée, 1920 x 1080 ou plus) et les captures françaises. Ne demande à personne de quitter et revenir.

### 28. Demander l'accès à la production

- Où : Play Console > tableau de bord de l'app > Demander l'accès à la production (Apply for production)
- Attente : Réponse par e-mail, en général 7 jours ou moins.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 (sans date, consultée le 2026-12-27)

Possible quand au moins 12 testeurs sont inscrits et que chacun l'a été en continu les 14 jours précédents. Questionnaire en trois parties : (1) le test fermé : facilité à recruter, si les testeurs ont utilisé toutes les fonctions, si l'usage ressemble à l'usage attendu en production, résumé des retours et façon de les recueillir ; (2) l'app : public visé, ce qu'elle apporte, installations attendues la première année (non public, sans effet sur l'éligibilité) ; (3) préparation : changements faits après le test, comment tu as jugé l'app prête. Réponds par des phrases concrètes tirées de ton journal. Motifs cités pour « continuez à tester » : moins de 12 inscrits, engagement insuffisant. Garde la liste des testeurs intacte tant que la réponse n'est pas arrivée.

### 29. Publier en production

- Où : Play Console > Tester et publier > Production
- Attente : Examen de la version de production : quelques jours.
- Source : https://support.google.com/googleplay/android-developer/answer/14151465 ; https://support.google.com/cloud/answer/7454865

Choisis les pays de production (voir la décision), crée la release de production à partir de la dernière version testée, relis la fiche en-US et fr-FR, envoie à l'examen. Idéalement la vérification OAuth est approuvée à ce moment : sinon les nouveaux utilisateurs voient l'écran « application non validée » et entament le plafond de 100. Une fois l'accès à la production accordé ET la version en ligne (pas avant : supprimer plus tôt ferait retomber le compteur) : ajoute le lien Google Play sur la page d'accueil, supprime les adresses des testeurs (liste Play, liste Cloud éventuelle) et ton journal de retours, retire la phrase « phase de test » de la politique.

### 30. Après la publication : surveiller trois choses

- Où : Ta boîte dédiée, Play Console, console Cloud
- Attente : Suivi continu.
- Source : https://support.google.com/cloud/answer/15549257 ; https://support.google.com/googleplay/android-developer/answer/11926878 ; https://support.google.com/googleplay/android-developer/answer/10787469

(1) Les clients OAuth inactifs pendant six mois sont supprimés automatiquement, avec un e-mail 30 jours avant et une restauration possible pendant 30 jours seulement : si un avis arrive, restaure le client, sinon Google Photos échoue (statut 10). (2) La prochaine hausse de niveau d'API cible (aucune date 2027 publiée à ce jour). (3) Toute évolution de l'app qui enverrait des données hors de l'appareil (rapports de plantage, statistiques, serveur, scope d'identité) oblige à revoir la sécurité des données, la politique et la déclaration OAuth.

## Travail dans le dépôt

### 1. 1. Filet de sécurité .gitignore

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/.gitignore

Ajouter *.jks, *.keystore, keystore.properties, *.p12, *.pem, *.aab, *.apk et revoir les noms de scripts périmés. 5 minutes. Ce n'est pas un verrou (le keystore vit hors du dépôt), mais à faire avant que le premier keystore existe et avant le commit de la tâche 2. Test : git check-ignore sur un nom de fichier fictif.

### 2. 2. Commit de l'état validé des phases 4 à 7, puis commit et étiquette par versionCode envoyé

- Nécessaire pour : test fermé
- Fichiers : Tout l'arbre de travail de /Users/ced/Documents/GitHub/a4photos

Sur demande explicite du propriétaire (étape 2 de sa liste) : committer l'état validé avant toute modification de la phase 8, puis un commit et une étiquette git pour chaque versionCode envoyé à Play, dès le premier envoi sur la piste interne ; conserver chaque AAB hors du dépôt. Sans cela, l'état testé par les testeurs n'est pas reproductible. 15 minutes, puis 5 minutes par envoi.

### 3. 3. (Seulement si le propriétaire change l'identifiant) Renommer l'applicationId

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle (applicationId), /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/capacitor.config.ts (appId), /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/src/main/res/values/strings.xml (package_name, custom_url_scheme)

Le namespace et le package Java peuvent rester. À faire AVANT que le propriétaire crée l'app dans la Play Console (jour 1-2 ; définitif ensuite). 15 minutes plus un essai de build debug sur le Pixel.

### 4. 4. Suffixe d'identifiant pour les builds de debug

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle (buildTypes.debug : applicationIdSuffix, et un libellé distinct)

Une fois le Pixel et le Chromebook sur la version signée par Play, aucun build de debug de même identifiant ne peut s'installer à côté : chaque séance de mise au point pendant les 14 jours obligerait à désinstaller la version Play et à perdre l'enregistrement automatique. Ajouter un applicationIdSuffix (par exemple .debug) au type debug. Le propriétaire crée dans le projet Cloud de DÉVELOPPEMENT un client OAuth Android avec le package suffixé et le SHA-1 de debug (l'ancien client de debug sans suffixe peut alors être supprimé, ce qui règle aussi la question « même package dans deux projets »). Vérifier que le FileProvider et les filtres d'intention utilisent bien l'identifiant effectif. Test : debug et release installés côte à côte, Google Photos fonctionne dans les deux. 45 minutes. À faire avant le premier envoi sur la piste interne.

### 5. 5. Exclure les données de la sauvegarde Android et du transfert d'appareil

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/src/main/AndroidManifest.xml (ligne 5), nouveaux fichiers res/xml/data_extraction_rules.xml et res/xml/backup_rules.xml

Si le propriétaire confirme l'option recommandée : allowBackup=false, plus android:dataExtractionRules (sections cloud-backup et device-transfer qui excluent tout) pour Android 12+, plus android:fullBackupContent avec les mêmes exclusions pour Android 7 à 11 (minSdk 24). Raison : allowBackup=false seul ne coupe pas le transfert d'appareil à appareil chez certains fabricants pour une cible API 31+. Lire la section cross-platform-transfer de la page (Android 16 QPR2) : très probablement sans effet sans app iOS. Test sur le Pixel : adb shell bmgr backupnow ne sauvegarde rien ; lire la page « Test backup and restore » pour l'essai de transfert ; dire au propriétaire exactement ce qui a été vérifié, car la politique ne doit affirmer que cela. Environ 1 heure. BLOQUE la publication des deux pages, l'envoi de la justification OAuth et l'invitation des testeurs. Source : https://developer.android.com/identity/data/autobackup (consultée le 2026-12-27).

### 6. 6. (Si le logo change) Régénérer toutes les icônes ; dans tous les cas produire les visuels Play et OAuth

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/src/main/res/mipmap-* et drawable*/splash*, /Users/ced/Documents/GitHub/a4photos/front/public/icons, plus fichiers hors APK : icône 512 x 512, visuel 1024 x 500, logo 120 x 120

Environ 30 fichiers d'icônes et d'écrans de démarrage plus les favicons web dérivent du logo. Produire aussi : icône Play 512 x 512 PNG 32 bits (carré plein, Play applique un masque à 30 %), visuel de présentation 1024 x 500 sans transparence, sans marque Google ni appareil, logo carré 120 x 120 pour l'écran de consentement. Prévoir une boucle d'approbation du nouveau logo par le propriétaire AVANT de décliner les fichiers : ce n'est pas seulement une demi-journée de production. Le logo 120 x 120 est nécessaire pour la vérification de marque (vers le 1er-3 janvier). Test : icône adaptative correcte sous masque rond et carré sur le Pixel et le Chromebook.

### 7. 7. Dialogue « À propos » : version, lien vers la politique de confidentialité, licences

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src (nouveau composant, menu existant), /Users/ced/Documents/GitHub/a4photos/front/src/i18n/en-US/index.ts, /Users/ced/Documents/GitHub/a4photos/front/src/i18n/fr/index.ts, tests

Exigence Play : un lien ou un texte de politique de confidentialité DANS l'app, en plus du champ de la console ; aujourd'hui il n'y en a aucun (seule la phrase sous le bouton Google Photos, GooglePhotosSource.vue lignes 69-70). Contenu : nom de l'app, versionName, lien « Privacy policy / Politique de confidentialité » qui ouvre l'URL publique dans le navigateur, liste des licences des bibliothèques et des trois polices (OFL 1.1, Apache 2.0, MIT ; jszip pris sous MIT) puisque le build de production retire les mentions. Dépend de l'URL définitive donnée par le propriétaire. Doit être dans le premier bundle. 2 à 3 heures, en et fr, avec tests. Source : https://support.google.com/googleplay/android-developer/answer/10144311.

### 8. 8. Revue de conformité Google Photos dans le code

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src/services/google-auth.ts (ligne 129), /Users/ced/Documents/GitHub/a4photos/front/src/services/picker-flow.ts, /Users/ced/Documents/GitHub/a4photos/front/src/components/photos/GooglePhotosSource.vue

Doit être terminée avant le premier bundle : c'est ce build qui est validé puis filmé. Déjà confirmé par lecture du dépôt le 2026-12-27 : le bouton Google Photos est en texte seul, sans icône (front/src/services/photo-sources.ts lignes 42-47) ; la session Picker est supprimée après l'import (front/src/services/google-photos-source.ts ligne 266) ; baseUrl n'apparaît que dans front/src/services/photos-picker.ts (construction de l'URL de téléchargement, ligne 155), ni dans l'enregistrement automatique ni dans l'archive .a4p, qui ne gardent que sourceId. RESTE À VÉRIFIER : que le script web Google Identity (google-auth.ts ligne 129) ne peut jamais s'exécuter dans la WebView Capacitor (règle « navigateurs sécurisés » : aucune demande d'autorisation dans une WebView). Corriger si besoin, puis retirer la ligne entre crochets de la justification OAuth. 20 minutes. Sources : https://developers.google.com/photos/support/ux-guidelines (2026-12-04) ; https://developers.google.com/identity/protocols/oauth2/policies (5 août 2026).

### 9. 9. (Si le propriétaire le décide, recommandé) Dialogue d'information unique avant la première autorisation Google

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src/components/photos/GooglePhotosSource.vue, fichiers i18n en-US et fr, tests

La règle Photos demande une information qui précède immédiatement la demande de consentement et un geste affirmatif. Aujourd'hui : une phrase statique sous le bouton. Option la moins chère : un dialogue affiché une fois, avec cette phrase et un bouton Continuer, avant le premier appel d'autorisation. Doit être dans le premier bundle (build validé à l'étape 19 et filmé à l'étape 23), sinon il faut un nouveau build, une nouvelle non-régression et une nouvelle vidéo. 1 à 2 heures. Source : https://developers.google.com/photos/support/api-policy (2026-12-02).

### 10. 10. (Seulement si le propriétaire le décide ; non recommandé) Afficher le compte Google connecté

- Nécessaire pour : vérification OAuth
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/src/main/java/io/github/a4photos/GoogleAuthorizePlugin.java, /Users/ced/Documents/GitHub/a4photos/front/src/services/google-auth.ts, composants photos, i18n, politique et page d'accueil

Deux voies décrites par Google : connexion préalable avec Credential Manager (demande un client Web comme client serveur dans le projet de production) ou ajout de scopes non sensibles (userinfo/profile/openid) et appel de l'endpoint userinfo. Dans les deux cas : page Data access, les deux chemins d'autorisation, vidéo, et les phrases « jamais votre nom ni votre e-mail » de tous les brouillons changent. Environ une demi-journée plus un nouvel essai sur les deux appareils ; à faire avant le premier bundle si retenu.

### 11. 11. Vérifier les textes de l'app qui dépendent de la décision de sauvegarde

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src/i18n/en-US/index.ts (lignes 146-158), /Users/ced/Documents/GitHub/a4photos/front/src/i18n/fr/index.ts (lignes 150-165)

La phrase photos.google.privacy dit que l'app garde les photos « sur cet appareil ». Vraie une fois la tâche 5 faite et testée ; à reformuler si le propriétaire garde la sauvegarde. 10 minutes.

### 12. 12. Configuration de signature release

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle (lignes 19-24)

Ajouter signingConfigs.release qui lit un keystore.properties situé hors du dépôt (ou ~/.gradle/gradle.properties) seulement s'il existe, pour que les builds de debug continuent de marcher sans la clé ; le référencer depuis buildTypes.release. Garder minifyEnabled false tant que la décision R8 n'est pas prise. Test : gradlew bundleRelease produit app-release.aab signé. 30 minutes. Nécessaire dès le jour 2-3 pour l'essai anticipé.

### 13. 13. Script de release reproductible avec garde-fous

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/package.json (script build:release), /Users/ced/Documents/GitHub/a4photos/front/README.md (lignes 44-57)

Quasar ne produit pas d'AAB : sans --debug il lance assembleRelease, ce qui donne un APK non signé. Voie fiable : quasar build -m capacitor -T android --skip-pkg (build web de production + cap sync) puis ./gradlew bundleRelease dans front/src-capacitor/android ; sortie app/build/outputs/bundle/release/app-release.aab. Le script doit TOUJOURS refaire le build web de production : les ressources actuellement synchronisées dans le projet Android sont un build de debug (14 fichiers .map, bouton « Photo de test » actif). Garde-fou : échec si assets/public contient un *.map ou si assets/capacitor.config.json contient une clé server. Prévoir aussi la sortie d'un APK release signé installable pour l'essai anticipé. Mettre à jour le README (il dit encore de toujours passer --debug). 1 heure avec un premier vrai passage ; le premier bundleRelease peut échouer sur lintVitalRelease, jamais exécuté.

### 14. 14. Essai anticipé du build release signé localement, et contrôles sur l'artefact

- Nécessaire pour : test fermé
- Fichiers : aucun fichier modifié ; lecture de l'AAB et de l'APK dérivé

Avec le propriétaire (son étape 12), jour 2-3 : installer sur le Pixel le build release signé avec la clé d'envoi et lancer Google Photos avec le client « clé d'envoi » du projet de production. Résultat attendu et repli : voir l'étape 12 du propriétaire. Contrôles sur l'artefact : aucune ligne application-debuggable (aapt2 dump badging), donc WebView non inspectable ; aucune entrée lib/ ni fichier .so ; autorisations = INTERNET plus l'autorisation interne DYNAMIC_RECEIVER, pas d'AD_ID, pas de READ_MEDIA_* ; pas de fichier .map ; pas de bouton « Photo de test ». À confirmer ensuite dans l'explorateur de bundle de la Play Console. 1 heure.

### 15. 15. Non-régression complète sur le build release, puis sur la version signée par Play

- Nécessaire pour : test fermé
- Fichiers : aucun ; liste de la phase 7 dans /Users/ced/Documents/GitHub/a4photos/docs/PLAN.md

Commencer sur le build local de la tâche 14, refaire via la piste interne sur le Pixel et le Chromebook : toute la liste de la phase 7, plus les points du niveau 3 « Adaptive ready » : redimensionner et agrandir/restaurer la fenêtre pendant l'édition d'un texte et pendant un export PDF, écran partagé, retour prédictif, saisie au clavier physique, clic, sélection et défilement à la souris. Y joindre la relecture ligne à ligne des puces de la fiche (étape 19 du propriétaire). Une demi-journée. Source : https://developer.android.com/docs/quality-guidelines/adaptive-app-quality/tier-3.

### 16. 16. Écrire les deux pages statiques (accueil et politique), en anglais et en français, après avoir vérifié ce que l'app supprime

- Nécessaire pour : test fermé
- Fichiers : Hors de ce dépôt : un petit site statique séparé (4 fichiers HTML et une feuille de style). À lire dans le dépôt : /Users/ced/Documents/GitHub/a4photos/front/src/services/autosave-db.ts (deleteAssets ligne 328, clear ligne 358), le store de la bibliothèque, /Users/ced/Documents/GitHub/a4photos/front/src/services/device-photos.ts (lignes 70-75)

AVANT d'écrire, établir trois faits et les donner au propriétaire : (a) quand une photo est retirée de la liste, ou quand on commence un nouveau document, à quel moment ses octets sont-ils réellement supprimés d'IndexedDB (deleteAssets existe ; son moment d'appel n'a pas été tracé) et quand les copies du cache sont-elles purgées ; (b) les photos de l'appareil sont-elles réduites à l'import comme celles de Google Photos (celles-ci le sont à 3508 px de grand côté : front/src/editor/constants.ts ligne 75 ; device-photos.ts utilise maxLongSide ou minLongSide selon un cas non lu) ; (c) le chemin de menu Android exact pour effacer les données, sur le Pixel et le Chromebook. Adapter les phrases des brouillons en conséquence (par exemple « retirées du stockage de l'app au prochain enregistrement automatique »). Contraintes des pages : HTML simple, pas de PDF ni d'iframe, pas de cookies ni de mesure d'audience, titre de la politique contenant « Privacy Policy », lien accueil vers politique identique à l'URL de l'écran de consentement, phrases Limited Use de Google en anglais avec leurs liens (aussi sur les pages françaises), section « gérer et supprimer vos données », ligne de marques. Le propriétaire publie lui-même. Une demi-journée.

### 17. 17. Chercher la déclaration de données de play-services-auth 22.0.0

- Nécessaire pour : test fermé
- Fichiers : aucun ; /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle pour la version

La page générale de Google sur les services Play ne couvre que base, basement, tasks et oss-licenses. Chercher une déclaration propre à la bibliothèque d'authentification, et demander au propriétaire de regarder l'index des SDK de la Play Console. Tant que ce n'est pas trouvé, la réponse « aucune donnée collectée » reste une lecture raisonnée, pas une certitude. 30 minutes. Avant l'étape 21 du propriétaire. Source : https://developers.google.com/android/guides/play-data-disclosure.

### 18. 18. Lire les exigences Play datées de février 2027

- Nécessaire pour : test fermé
- Fichiers : aucun

15 minutes, pendant la première semaine : ouvrir https://support.google.com/googleplay/android-developer/answer/17492799 (optimisation du code et mémoire ; connue seulement par un résumé de recherche : seuil évoqué de 10 Mo de code DEX) et https://developer.android.com/guide/practices/page-sizes (pages de 16 Ko : sans objet ici, aucun fichier .so). Noter ce que la page exige réellement, puis lire la taille DEX dans l'explorateur de bundle juste après le premier envoi interne (étape 20 du propriétaire) et décider R8 à ce moment : la mise à jour de la piste fermée et la version de production tombent en février 2027 avec minifyEnabled false.

### 19. 19. (Si retenu à l'étape 20) Activer R8

- Nécessaire pour : production
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle (lignes 20-23), /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/proguard-rules.pro

Règles de conservation attendues suffisantes via Capacitor et play-services-auth, mais non prouvées ; garder SourceFile et LineNumberTable ; passer à proguard-android-optimize.txt si AGP le demande. Non-régression complète ensuite (impression, PDF, .a4p, Google Photos, retour) sur les deux appareils, via la piste interne, puis mise à jour de la piste fermée. 2 heures plus l'essai.

### 20. 20. Deux captures d'écran de téléphone en anglais, et un document d'exemple

- Nécessaire pour : test fermé
- Fichiers : aucun fichier du dépôt ; un document d'exemple .a4p

Depuis la version release de la piste interne, sur le Pixel, langue anglaise : au moins 2 captures (page portrait finie ; panneau photos avec les deux sources), 1080 x 1920, recadrées en 9:16 sans étirer. Pas de visages, pas d'adresse, noms de fichiers neutres, jamais l'interface de Google. Nécessaires pour la fiche minimale, donc pour envoyer la version fermée. 1 heure avec le propriétaire.

### 21. 21. Source unique pour la version

- Nécessaire pour : test fermé
- Fichiers : /Users/ced/Documents/GitHub/a4photos/front/src-capacitor/android/app/build.gradle (lignes 10-11), /Users/ced/Documents/GitHub/a4photos/front/package.json (ligne 3), éventuellement un fichier version.properties

versionCode 1 est valide pour le premier envoi ; le versionName est celui décidé par le propriétaire. Avant le deuxième envoi : une source unique (par exemple versionName lu dans front/package.json, versionCode dans une propriété Gradle), versionCode strictement croissant (maximum 2100000000). 30 minutes. Source : https://developer.android.com/studio/publish/versioning.

### 22. 22. Essai de la mise en page sur émulateurs de tablette

- Nécessaire pour : test fermé
- Fichiers : aucun

Aucune mise en page tablette n'a jamais été exécutée. Avec la version release sur des émulateurs Android Studio 7 et 10 pouces : parcours court (ajouter une photo, texte, PDF, rotation). À faire avant que la fiche mentionnant « tablettes » soit envoyée ; sinon le propriétaire retire le mot de la première fiche et la tâche passe avant la production. 1 heure.

### 23. 23. Jeux complets de captures : tablette 7 pouces, 10 pouces, Chromebook, et versions françaises

- Nécessaire pour : production
- Fichiers : aucun fichier du dépôt ; le document d'exemple de la tâche 20

Scènes : page portrait finie ; panneau photos ; photo sélectionnée avec ses poignées ; bloc de texte sélectionné ; page paysage avec la grille ; aperçu d'impression ou résultat PDF (imprimante « Enregistrer au format PDF »). Tablettes : émulateurs. Chromebook : appareil réel, fenêtre 16:9 ou recadrage, 1920 x 1080 ou plus. 4 captures minimum par jeu fourni. Pendant les 14 jours. Environ 3 heures avec le propriétaire.

### 24. 24. Nettoyages facultatifs

- Nécessaire pour : facultatif
- Fichiers : res/mipmap-anydpi-v26/ic_launcher*.xml (calque monochrome), AndroidManifest.xml lignes 38-56 (catégories BROWSABLE inutiles), res/xml/file_paths.xml (limiter au cache), tests et drawables du gabarit, lignes google-services, blocs morts de /Users/ced/Documents/GitHub/a4photos/front/quasar.config.ts, /Users/ced/Documents/GitHub/a4photos/front/package.json ligne 12 (adresse e-mail de l'auteur)

Aucun n'est exigé par Play. Chacun demande un nouvel essai ciblé (ouverture d'un .a4p depuis Fichiers, choix de photos). L'adresse dans package.json n'est dans aucun build ; à remplacer par l'adresse dédiée si le dépôt est public.

## Risques

- Moins de 12 testeurs restés inscrits 14 jours d'affilée : un départ qui fait passer sous 12 repousse la demande. Parade : 15 à 20 inscrits, relances à J7 et J13, ne jamais demander de quitter et revenir, vérifier le pays Play de chacun avant l'envoi du lien, ne rien supprimer de la liste avant la mise en production.
- Testeurs perdus sans bruit : compte géré par une école ou un employeur, compte d'enfant supervisé, appareil antérieur à Android 7, pays Play absent de la piste. Parade : conditions écrites dans l'invitation, confirmation d'installation demandée à chacun.
- Période des fêtes (28 décembre - 3 janvier) : examens Google et réponses des testeurs plus lents ; la date « au plus tôt le 5 février » n'a aucune marge.
- Demande de production renvoyée pour « engagement insuffisant » : Google ne dit pas comment il le mesure. Parade : consignes précises aux testeurs, journal des retours, au moins une mise à jour publiée pendant le test, réponses concrètes au questionnaire.
- Google Photos en panne chez tous les testeurs (statut 10) parce qu'une empreinte de la clé de signature Play n'a pas de client OAuth Android : la signature hybride donne trois clés. Parade : piste interne d'abord, un client par SHA-1 affiché, essai sur le Pixel ET le Chromebook avant d'inviter qui que ce soit.
- La variante à deux projets Cloud repose sur deux hypothèses non vérifiées (projet sans client Web ; même package dans deux projets). Parade : essai anticipé au jour 2-3 avec la clé d'envoi, replis écrits à l'étape 12, suffixe d'identifiant pour le debug.
- Le champ « e-mail d'assistance » de l'écran de consentement n'accepte peut-être que l'adresse du compte connecté ou un groupe Google : ton adresse privée s'afficherait, ou le projet devrait appartenir à un autre compte, ce qui change qui vérifie le domaine. Parade : regarder la liste le jour 1, avant la Search Console.
- Refus pour ressemblance avec Google (logo aux quatre couleurs, mot « Photos » dans le nom, lien avec Google Photos), côté Play ou côté marque OAuth : nouveau logo, nouveaux visuels, nouveaux examens. Parade : changer la palette avant toute production de visuel ; pas de « Google » dans le titre, l'icône ni le visuel.
- Domaine refusé à la vérification de marque OAuth (sous-domaine tiers, ou domaine vérifié avec un autre compte Google), ou certificat HTTPS pas encore émis au moment de publier. Parade : domaine acheté le jour 1, propriété « Domaine » validée par DNS avec le compte propriétaire du projet Cloud.
- Vérification de marque (2 à 3 jours ouvrés) lancée trop tard : elle doit être vérifiée et publiée avant l'envoi de la vérification du scope. Parade : la lancer dès que les pages et le logo existent, sans attendre Play.
- Vérification OAuth plus longue que l'estimation, ou refusée (vidéo incomplète, justification floue, clients non prêts dans le projet, compte connecté non affiché, information avant consentement jugée insuffisante). Parade : projet de production propre, vidéo suivant la liste, dialogue d'information dans le premier bundle, boîte e-mail lue chaque jour ; l'app peut sortir en production avant l'approbation, avec l'écran d'avertissement.
- Plafond à vie de 100 nouveaux utilisateurs en production non vérifiée, non réinitialisable : testeurs et examinateurs en consomment ; si l'app est publiée avant l'approbation OAuth et attire du monde, Google Photos se bloque pour les suivants. Parade : envoyer la vérification tôt ; au besoin retarder la sortie en production de quelques jours.
- Note d'accès fausse pour les examinateurs de Play si la version fermée est envoyée alors que le projet OAuth est encore en « Testing ». Parade : envoyer après « Publish app », ou utiliser la variante de note prévue à l'étape 14.
- Première version release jamais exécutée : toutes les validations ont été faites sur des builds de debug ; le build de production ou lintVitalRelease peuvent révéler des défauts. Parade : essai anticipé au jour 2-3, puis non-régression complète sur la version de la piste interne.
- Bundle release contenant par erreur le build web de debug (fichiers .map, bouton « Photo de test », voire une URL de serveur de développement). Parade : script de release unique avec garde-fous ; ne jamais passer par l'assistant de signature d'Android Studio sans refaire le build web.
- Dialogue d'information ou correction Google Photos ajoutés après le premier bundle : nouveau build, nouvelle non-régression, nouvelle vidéo. Parade : tâches 8 et 9 du dépôt avant le premier envoi.
- Impossibilité de déboguer pendant le test sans désinstaller la version Play (même identifiant, autre certificat) et perdre l'enregistrement automatique. Parade : suffixe d'identifiant pour le debug avant le premier envoi interne.
- État testé non reproductible : rien n'est committé depuis la phase 3. Parade : commit avant la phase 8, puis commit et étiquette par versionCode envoyé.
- Examen de la première version fermée ou de la déclaration de public cible plus long que prévu (jusqu'à 7 jours ou plus pour un compte neuf). Parade : remplir le Contenu de l'application dès que la politique est en ligne ; envoyer la version fermée sans attendre les captures tablette et Chromebook.
- Liste « Configurer votre application » différente de ce plan. Parade : créer l'app au jour 1-2 et lire la liste aussitôt.
- Vérifications du compte Play inachevées (identité, appareil, téléphone) : aucun envoi à l'examen n'est possible. Parade : contrôle le 28 décembre.
- Déclaration commerçant / non-commerçant oubliée : après le 1er février 2027, mises à jour bloquées et retrait possible. Parade : étape 4 dès le premier jour.
- Textes publiés faux par rapport au build (« reste sur votre appareil », « désinstaller efface tout », « retirer une photo la supprime », « fonctionne hors ligne », « tablettes », puces de fonctions) : incohérence relevable par les deux examens. Parade : aucun texte publié avant l'essai de la sauvegarde et la vérification du comportement de suppression ; relecture ligne à ligne de la fiche à l'étape 19.
- Exigences techniques Play de février 2027 (optimisation du code) lues seulement par résumé, alors que la mise à jour du test et la production tombent en février avec la minification désactivée. Parade : lecture la première semaine, taille DEX à l'étape 20, décision R8 à ce moment.
- Perte de la clé d'envoi ou de ses mots de passe : mises à jour bloquées jusqu'à la réinitialisation par Google. Parade : deux sauvegardes hors du dépôt.
- Suppression automatique d'un client OAuth inactif depuis six mois : Google Photos casse. Parade : surveiller la boîte de contact, restaurer dans les 30 jours.
- Rapport de pré-lancement peu utile ou alarmant : l'interface est une WebView et un canevas ; ce sont des avertissements, pas des blocages.

## Non vérifié à la source

- Contenu exact de la liste « Configurer votre application » exigée avant un test fermé (icône, visuel et 2 captures demandés à ce stade ou non) : seule la phrase « après avoir terminé la configuration de l'app » est sourcée ; à lire sur le tableau de bord à l'étape 8.
- Qu'une version de test fermé soit examinée par Google avant que le lien d'inscription fonctionne, et la durée de cet examen : non écrit sur les pages lues.
- Si un testeur doit installer l'app ou seulement s'inscrire pour compter : la page ne parle que d'inscription, mais cite l'engagement insuffisant comme motif de refus.
- Que les comptes et Chromebooks gérés par une école ou un employeur ne puissent souvent pas rejoindre un test ni installer depuis Play ; qu'un public cible 18+ bloque un compte d'enfant supervisé : de mémoire.
- Si une piste fermée neuve démarre avec un pays déjà sélectionné.
- Que le champ « User support email » de la page Branding n'accepte que l'adresse du compte connecté ou un groupe Google géré par ce compte : de mémoire, non vérifié ; à lire dans la console le jour 1.
- Qu'on puisse lancer « Verify Branding » et « Publish branding » alors que le projet est encore en « Testing ».
- Délai d'émission du certificat HTTPS chez un hébergeur statique après la propagation DNS (jusqu'à une journée) : de mémoire.
- Les deux chemins de menu donnés pour la page « Détails du compte » de la Play Console : les libellés peuvent différer.
- Montant des frais d'inscription Play (25 USD de mémoire) ; qu'une app gratuite ne puisse pas devenir payante ensuite.
- Libellés exacts des questions de la console sur l'identifiant publicitaire, les apps gouvernementales et les actualités ; pages non rouvertes par le contrôle : règles WebView et fonctionnalité minimale, règle Données utilisateur pour la divulgation visible et la suppression de compte, règle des métadonnées, déclaration des apps de santé.
- Limite de 500 caractères des notes de version et page sur l'usurpation (9888374) du côté fiche : plausibles, non rouvertes par le contrôle.
- Ce que transmet play-services-auth 22.0.0 par lui-même : aucune déclaration publiée trouvée ; la réponse « aucune donnée collectée » en dépend.
- Que le jeton OAuth n'entre dans aucun type de données du formulaire de sécurité des données : lecture raisonnée, la page de Google n'en parle pas.
- Comment Google considère la sauvegarde Android du point de vue de la « collecte » ; que le stockage IndexedDB de la WebView fasse partie des données sauvegardées par défaut (déduction, non testée sur appareil).
- Que les examinateurs de Play ne puissent pas utiliser Google Photos quand l'écran de consentement est en « Testing », et qu'ils consomment le plafond de 100 en production non vérifiée : déductions.
- Apparence de l'avertissement de test et de l'écran « application non validée » dans la feuille de consentement des services Play sur Android, et ce que voit un compte non inscrit en mode Testing.
- Que retirer un utilisateur de test libère une place sur les 100.
- Qu'un couple package + SHA-1 ne puisse exister que dans un seul projet Cloud à la fois ; qu'un même package puisse être enregistré dans deux projets avec des SHA-1 différents : à trancher par l'essai de l'étape 12.
- Qu'AuthorizationClient fonctionne dans un projet sans aucun client Web : à trancher par l'essai de l'étape 12.
- Que la variante « nouveau projet Cloud pour la production, projet actuel conservé pour le développement » ne pose aucun autre problème : déduction pour appliquer la règle des projets séparés sans toucher au code.
- Que la console Play affiche bien une empreinte SHA-1 pour chacune des trois clés de la signature hybride, et quelle clé chaque version d'Android présente.
- Que le vérificateur OAuth accepte, pour un client Android natif, la page Clients à la place de l'identifiant client dans une barre d'adresse : seul un résumé de développeur de 2022 va dans ce sens ; le plan ne s'appuie pas sur une dispense.
- Qu'une phrase à côté du bouton suffise comme information « juste avant le consentement » ; que l'absence d'affichage du compte connecté soit acceptée : appréciation du vérificateur.
- Qu'aucun compte de facturation ne soit nécessaire pour l'API Photos Picker : cohérent avec les pages, non écrit.
- Acceptation ou refus réel d'un hôte github.io comme domaine autorisé : la règle officielle exclut les plateformes tierces sans la nommer ; les refus viennent de deux fils de forum de 2026.
- Jugement sur le logo : le fichier n'a pas été ouvert ; aucune page ne donne de critère de couleur pour une icône d'app ; le risque est une appréciation.
- Formulation exacte de la mention de marque pour Google Photos : la ligne des brouillons n'est pas un texte de Google.
- Droit suisse et européen (LPD art. 19, LCD art. 3 al. 1 let. s, RGPD art. 13 et 27), suffisance de nom + pays + e-mail sans adresse postale, obligation de publier la déclaration dans chaque langue du site : de mémoire ou par résumé de recherche (la page du PFPDT renvoyait une erreur) ; ce n'est pas un avis juridique.
- Que Google Play fournisse au développeur uniquement des statistiques agrégées et non nominatives (phrase ajoutée à la politique) : formulation générale, à relire à côté de ce que la Play Console te montre réellement.
- Qu'une app signée avec un autre certificat ne puisse pas s'installer par-dessus la version existante : comportement général d'Android, non relu à une source aujourd'hui.
- Que Play refuse les bundles débogables ; que le premier bundleRelease puisse échouer sur lintVitalRelease.
- Passage de bundleRelease en argument supplémentaire de la commande de build Quasar : déduit du code, non exécuté ; le plan s'appuie sur l'autre voie.
- Si R8 est activé : absence de règle de conservation supplémentaire nécessaire ; dépréciation de proguard-android.txt dans les versions récentes d'AGP ; avertissement Play en l'absence de fichier de mapping.
- Exigences Play d'optimisation du code et de mémoire à échéance février 2027 (seuil de 10 Mo de DEX, page 17492799) : connues par des résumés de recherche, page non ouverte ; lecture prévue la première semaine.
- Date de la prochaine hausse du niveau d'API cible (API 37 vers août 2027) : aucune date publiée.
- Effet de la vérification des développeurs Android sur les installations de debug par adb ; classement ou étiquetage par type d'appareil sur Play.
- Icônes à thème dérivées automatiquement sur les Android récents quand aucun calque monochrome n'est fourni ; restriction du FileProvider au seul cache sans effet de bord ; comportement du FileProvider et des filtres d'intention avec un identifiant de debug suffixé.
- Section cross-platform-transfer des règles d'extraction : très probablement sans effet sans app iOS, non testé.
- Ce que suppriment réellement « retirer une photo de la liste » et « nouveau document » dans IndexedDB et dans le cache, et à quel moment (la fonction deleteAssets existe dans autosave-db.ts ; son moment d'appel n'a pas été tracé) : les phrases de suppression de la politique et de la page d'accueil en dépendent.
- Si les photos de l'appareil sont réduites à l'import (device-photos.ts utilise la même constante de 3508 px avec une condition non lue) ; seule la réduction des photos Google Photos est établie.
- Que le script web Google Identity (google-auth.ts ligne 129) ne puisse jamais s'exécuter dans la WebView Capacitor : non tracé ligne à ligne.
- Affirmations des brouillons à vérifier sur un appareil : chaque puce de fonctions de la fiche, « le reste fonctionne hors ligne », la prise en charge des tablettes (jamais exécutée), Android 7 à 13 (jamais essayé), le chemin de menu Android pour effacer les données, le rendu des puces dans la console ; les nombres de caractères des textes de fiche sont à relire sur le compteur de la console.
- Faits du dépôt non revérifiés (chemins interdits ou fichiers non relus) : statut git des scripts d'installation et du logo ; numéros de ligne de picker-flow.ts, image-download.ts, autosave-db.ts (lignes 13-37) et project-archive.ts.
- Liste des autorisations du build release : déduite du manifeste fusionné de debug, aucun bundle release n'existe encore.
- Règles de fermeture des comptes développeur inactifs ; détection par Google des services de testeurs payants ; existence de communautés d'échange de testeurs.
- Prix d'un nom de domaine (10 à 20 CHF par an) et règles d'usage du badge officiel Google Play : de mémoire.

## Brouillons

### Formulaire « Sécurité des données »

Formulaire « Sécurité des données » (Play Console > Contenu de l'application > Sécurité des données). Obligatoire aussi pour une piste fermée (seule la piste interne en est dispensée). Tu en es seul responsable ; les réponses ci-dessous sont une lecture raisonnée des définitions de Google, pas une règle citée : la page ne parle pas des jetons OAuth.

À remplir seulement après deux contrôles : (1) la déclaration de données de play-services-auth 22.0.0 a été cherchée (tâche 17 du dépôt) et tu as regardé l'index des SDK de la Play Console : si Google y annonce une collecte, la réponse à la question 1 change ; (2) la liste des autorisations du bundle release est confirmée dans l'explorateur de bundle (INTERNET seulement, pas d'AD_ID).

Question 1 : « Votre application collecte-t-elle ou partage-t-elle l'un des types de données utilisateur requis ? » Réponse : NON.
Pourquoi, flux par flux :
- « Collecter » signifie transmettre des données hors de l'appareil par l'app ou ses SDK ; les données traitées uniquement sur l'appareil ne sont pas à déclarer.
- Photos de Google Photos : elles vont de Google vers l'appareil, jamais dans l'autre sens.
- Photos de l'appareil, textes, documents, PDF : traités sur l'appareil uniquement. L'impression et l'enregistrement d'un fichier à l'emplacement choisi sont des actions de l'utilisateur.
- Ce que l'utilisateur fait dans le sélecteur de Google se passe entre lui et Google, dans un onglet de navigateur, hors de l'app.
- Le jeton d'accès et l'identifiant de session sont émis par Google et ne repartent que vers Google, à la demande de l'utilisateur ; aucun type de données de la liste ne les décrit.
- Aucun serveur, aucune statistique, aucun rapport de plantage intégré à l'app, aucune publicité. (Les statistiques que Google Play te montre ne passent pas par l'app.)
Conséquence : les questions sur le chiffrement en transit et sur la demande de suppression ne sont normalement pas posées ; la fiche affichera « Aucune donnée collectée » et « Aucune donnée partagée ».

Si la console pose quand même ces questions :
- Création de compte : l'application ne permet pas de créer un compte (l'autorisation Google n'est pas un compte de l'app). Ne coche pas « OAuth » comme méthode de création de compte.
- URL de suppression de compte : sans objet ; si un champ facultatif existe, laisse-le vide ou pointe vers la section « Gérer et supprimer vos données » de la page d'accueil.

URL de la politique de confidentialité : l'URL anglaise publiée, identique à celle du lien dans l'app.

Sauvegarde Android : si elle est exclue (recommandé), la question ne se pose plus ; si elle reste, rien n'établit comment Google la considère.

Cohérence : la politique publiée et ce formulaire doivent dire la même chose.

Réponse de repli, si tu préfères la lecture la plus prudente (non recommandée, elle afficherait une collecte que tu ne fais pas) : Oui ; chiffrées en transit : Oui (tout passe en HTTPS) ; type « Appareil ou autres identifiants », collecté, non partagé, traitement éphémère : Oui, facultatif, finalité « Fonctionnement de l'application ».

À revoir si l'app reçoit un jour des rapports de plantage, des statistiques, un serveur ou un scope d'identité.

Autres déclarations du Contenu de l'application (étape 14) : annonces : Non ; fonctionnalités financières : aucune ; santé : aucune ; application gouvernementale : Non ; actualités : Non ; identifiant publicitaire : Non (libellés de ces trois dernières à lire dans la console).

### Justification du scope (formulaire OAuth, en anglais)

A4 Photos is a free Android app that lets a user lay out photos on A4 pages, add text, and print the page or export it as a PDF. It has no backend server, no user accounts, no analytics and no ads.

Scope requested: https://www.googleapis.com/auth/photospicker.mediaitems.readonly (the only scope the app requests).

Feature: the “Add from Google Photos” button. The user taps it, [if the dialog was added: confirms a short in-app notice explaining what the app will receive,] grants access, and selects photos in Google's own Photos Picker, which opens in a browser tab outside the app. The app then reads the list of the items the user picked and downloads those images (resized to at most 3508 pixels on the long side) to the device so that the user can place them on a page, edit the layout, print it or export a PDF. Storing, editing, printing and exporting the user's own images is the use case the Picker API is intended for.

How the data is used and stored: only the items the user selected are accessed (image bytes, file name, type, creation time, dimensions and the media item ID). They are stored only on the user's device, in the app's private storage and in the document files the user chooses to save; the app's data is excluded from Android cloud backup and device-to-device transfer. [If Android backup is kept, replace by: They are kept in the app's private storage on the user's device and in the document files the user chooses to save; the user's own Android backup may include the app's storage.] Nothing is sent to the developer or to any third party; no human other than the user sees the data. Picker base URLs are used only for the immediate download and are not stored. The picker session is deleted after the import. The access token is sent only to Google endpoints over HTTPS. The user can remove photos, clear the app's storage, and revoke access with the in-app Disconnect button.

Why a narrower scope is not possible: this is the narrowest scope that lets a user choose photos from their Google Photos library; the app never sees the rest of the library. The app requests no identity scopes (no email, profile or openid), so it never learns who the user is, which is also why it does not display an account name.

Implementation notes for the reviewer: authorization uses the native Google Identity Services AuthorizationClient on Android, not an embedded WebView. [Keep only if the day-2 test passed and no Web client was added; otherwise list the actual clients: The project contains only Android OAuth clients (package name plus the SHA-1 fingerprints of the Google Play app signing keys).] The Android consent sheet has no address bar; the demo video therefore shows the consent sheet and then the Android client on the Clients page of the Cloud console.

Privacy policy: [policy URL]. Home page: [home page URL]. Demo video: [unlisted YouTube link].

[Before sending: the engineer confirms that the Google Identity web script can never run inside the app's WebView (google-auth.ts); remove this line.]

### Fiche Play – français

Titre (30 max) : A4 Photos

Description courte (80 max) : Vos photos et vos textes sur des pages A4, à imprimer ou à exporter en PDF.

Description complète (4 000 max). [Chaque puce est à vérifier sur la version release à l'étape 19 avant de coller ; supprimer celles qui ne sont pas vraies.]
A4 Photos met vos photos en page sur des feuilles A4, telles qu'elles sortiront de l'imprimante.

Ajoutez des photos depuis votre appareil ou depuis votre bibliothèque Google Photos. Déplacez-les, redimensionnez-les, faites-les pivoter, recadrez-les, superposez-les, ajoutez du texte. Puis imprimez la page ou exportez un PDF.

Fonctions
• Pages A4 en portrait ou en paysage, au choix pour chaque page
• Photos : déplacer, redimensionner, pivoter, recadrer, premier plan
• Textes : trois polices, taille, couleur, gras, italique
• Grille magnétique facultative et repère de marge à 5 mm, jamais imprimés
• Plusieurs pages par document ; fichier à enregistrer et à rouvrir plus tard
• Export PDF à 300 ppp ou impression directe
• Téléphones, tablettes et Chromebooks : doigt, souris ou clavier [retirer « tablettes » tant que l'essai sur émulateur n'est pas fait]

Confidentialité
• Pas de compte, pas de publicité, pas de suivi.
• Photos et documents restent sur votre appareil. L'application n'envoie rien au développeur. [Si la sauvegarde Android est conservée : Photos et documents sont conservés par l'application sur votre appareil. L'application n'envoie rien au développeur.]
• Compatible avec Google Photos : l'application ne reçoit que les photos que vous choisissez dans l'écran de sélection de Google, et vous pouvez vous déconnecter à tout moment. Cette option demande un compte Google et Internet[ ; le reste fonctionne hors ligne : à garder seulement après vérification en mode avion].

Google Photos est une marque de Google LLC. Cette application n'est ni affiliée à Google ni approuvée par Google.

Nouveautés (500 max) : Première version : mettez en page photos et textes sur des pages A4, enregistrez votre document, imprimez-le ou exportez un PDF. Photos de l'appareil ou de Google Photos.

Catégorie : Photographie (ou Productivité). E-mail de contact : [adresse dédiée]. Site web : [URL de la page d'accueil].

### Fiche Play – anglais

Title (max 30): A4 Photos

Short description (max 80): Arrange your photos on A4 pages, add text, then print or export a PDF.

Full description (max 4,000). [Every bullet must be checked on the release build at step 19 before pasting; delete any that is not true.]
A4 Photos lets you lay out your photos on A4 pages, as they will come out of the printer.

Add photos from your device or choose them in your Google Photos library. Move, resize, rotate and crop them, overlap them, add text. Then print the page or export a PDF.

Features
• A4 pages in portrait or landscape, chosen page by page
• Photos: move, resize, rotate, crop, bring to front
• Text blocks: three fonts, size, color, bold, italic
• Optional snapping grid and 5 mm margin guide, never printed
• Several pages per document; save it as a file and reopen it later
• PDF export at 300 dpi, or direct printing
• For phones, tablets and Chromebooks: touch, mouse or keyboard [drop “tablets” until the tablet emulator test is done]

Privacy
• No account, no ads, no tracking.
• Photos and documents stay on your device. The app sends nothing to the developer. [If Android backup is kept: Photos and documents are kept by the app on your device. The app sends nothing to the developer.]
• Works with Google Photos: the app only receives the photos you choose in Google's selection screen, and you can disconnect at any time. This option needs a Google account and an internet connection[; everything else works offline: keep only after checking in airplane mode].

Google Photos is a trademark of Google LLC. This app is not affiliated with or endorsed by Google.

What's new (max 500): First version: lay out photos and text on A4 pages, save your document, print it or export a PDF. Photos from your device or from Google Photos.

Category: Photography (or Productivity). Contact e-mail: [dedicated address]. Website: [home page URL].

### Politique de confidentialité – français

A4 Photos : politique de confidentialité
Dernière mise à jour : [date]. Cette page : [URL de la politique]

Responsable
A4 Photos est publiée par [nom du propriétaire], particulier établi en Suisse. Contact : [e-mail de contact].

En bref
A4 Photos n'a ni serveur, ni comptes d'utilisateur, ni publicité, ni mesure d'audience. Vos photos et vos documents restent sur votre appareil. [Si la sauvegarde Android est conservée, remplacer la phrase précédente par : Vos photos et vos documents sont conservés par l'application sur votre appareil ; voir « Sauvegarde Android » plus bas.] L'application elle-même n'envoie rien sur vous au développeur. Google Play fournit au développeur des statistiques agrégées et non nominatives sur les installations et les plantages, selon les règles de confidentialité de Google.

Ce que l'application traite sur votre appareil
- Les photos que vous ajoutez, depuis votre appareil ou depuis Google Photos, avec leur nom de fichier.
- Les pages que vous composez : mise en page et textes.
- Un enregistrement automatique de votre travail en cours, conservé dans l'espace privé de l'application pour que vous le retrouviez au prochain lancement.
- Les documents (.a4p) et les PDF que vous enregistrez, à l'emplacement de votre choix. Un document contient une copie des photos qu'il utilise (les photos venues de Google Photos y sont enregistrées en taille réduite[ ; l'ingénieur confirme si celles de l'appareil le sont aussi]), leur nom de fichier et, pour les photos venues de Google Photos, l'identifiant que Google donne à chaque photo. La personne à qui vous transmettez ce fichier les reçoit aussi.
L'application n'envoie rien de tout cela au développeur. Quand vous imprimez, la page est remise au service d'impression d'Android et à l'imprimante que vous choisissez ; quand vous enregistrez un fichier, il va à l'emplacement que vous choisissez, qui peut être un service de stockage en ligne. Ces services appliquent leurs propres règles.

Sauvegarde Android
[Garder UNE des deux phrases. Si la sauvegarde est exclue et testée : Les données de l'application sont exclues de la sauvegarde cloud d'Android et du transfert d'appareil à appareil. / Si la sauvegarde reste activée : Si la sauvegarde est activée dans les réglages d'Android et que les données de l'application ne dépassent pas la limite de taille d'Android, Android peut les inclure, photos comprises, dans la sauvegarde de votre propre compte Google, et les copier lors d'un changement d'appareil.]

Google Photos
Si vous choisissez « Ajouter depuis Google Photos », Google vous demande d'autoriser A4 Photos à voir les photos que vous sélectionnez. L'application demande cette seule autorisation, jamais votre nom, votre adresse e-mail ni le reste de votre bibliothèque.
- Ce à quoi l'application accède : uniquement les photos que vous sélectionnez dans l'écran de sélection de Google, avec leur nom de fichier, leur type, leur date, leurs dimensions (largeur et hauteur) et l'identifiant que Google donne à chaque photo.
- Ce qu'elle en fait : les photos sont téléchargées de Google directement sur votre appareil et placées dans votre liste de photos pour être posées sur vos pages. Rien d'autre.
- Où elles sont conservées : sur votre appareil uniquement, comme décrit plus haut. [Si la sauvegarde Android est conservée : dans l'espace de l'application sur votre appareil ; voir « Sauvegarde Android » plus haut.]
- Partage : aucun. L'application ne transmet ces données ni au développeur ni à un tiers.
- La clé d'accès que Google remet à l'application ne sert qu'à dialoguer avec Google et n'est envoyée nulle part ailleurs. L'application ne la garde qu'en mémoire ; sur Android, les services Google Play, composant Google de votre appareil, la conservent et la renouvellent tant que vous laissez l'accès en place.
L'utilisation par A4 Photos des informations reçues des API Google respecte les règles de Google relatives aux données utilisateur des services API, y compris les exigences d'utilisation limitée. Déclaration dans les termes de Google : “A4 Photos' use of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. The use of information received from Photos APIs will adhere to the Google User Data Policy, including the Limited Use requirements.” [Recopier ces deux phrases depuis https://developers.google.com/photos/support/api-policy le jour de la publication.]
Quand vous utilisez cette option, votre appareil dialogue directement avec Google ; les règles de confidentialité de Google s'appliquent à cet échange : https://policies.google.com/privacy

Conservation et suppression
Vos données restent jusqu'à ce que vous les supprimiez. Vous pouvez : retirer des photos de la liste dans l'application ; commencer un nouveau document [l'ingénieur confirme ce que chacune de ces deux actions supprime et à quel moment, puis la phrase est précisée, par exemple : « elles sont retirées du stockage de l'application au prochain enregistrement automatique »] ; supprimer les fichiers que vous avez enregistrés ; effacer les données de l'application dans les réglages d'Android ou la désinstaller[seulement si la sauvegarde est exclue et testée : , ce qui efface tout ce qu'elle conservait]. Pour retirer l'accès à Google Photos, appuyez sur « Se déconnecter » dans l'application ou retirez A4 Photos sur https://myaccount.google.com/permissions . Le développeur ne détient aucune copie : il n'a rien à supprimer de son côté.

Sécurité
L'espace de stockage de l'application lui est réservé sur votre appareil. Tous les échanges avec Google passent par des connexions chiffrées (HTTPS).

Enfants
A4 Photos est un outil généraliste qui ne s'adresse pas aux enfants. L'application ne collecte de données auprès de personne.

Ce site et les e-mails
Ce site est hébergé par [hébergeur], qui, comme tout hébergeur, enregistre des données techniques telles que les adresses IP dans ses journaux. Le site n'utilise ni cookies ni mesure d'audience. Si vous écrivez à l'adresse de contact, votre message et votre adresse ne servent qu'à vous répondre, puis sont supprimés. [Pendant la phase de test seulement : Les adresses e-mail et les retours des testeurs ne servent qu'à mener le test et à répondre aux questions de Google à son sujet ; ils sont supprimés une fois l'application publiée.]

Vos droits
Vous pouvez demander à tout moment quelles données le développeur détient sur vous (en principe aucune) et les faire rectifier ou supprimer : écrivez à [e-mail de contact]. Vous pouvez aussi vous adresser au Préposé fédéral à la protection des données et à la transparence ou à l'autorité de protection des données de votre pays.

Modifications
Toute modification est publiée sur cette page avec sa date. Si l'application devait un jour traiter autrement les données Google des utilisateurs, votre accord vous serait redemandé auparavant.

English: [URL de la version anglaise]

### Politique de confidentialité – anglais

A4 Photos: Privacy Policy
Last updated: [date]. This page: [policy URL]

Who is responsible
A4 Photos is published by [owner's name], a private individual in Switzerland. Contact: [contact e-mail].

In short
A4 Photos has no server, no user accounts, no advertising and no analytics. Your photos and documents stay on your device. [If Android backup is kept, replace the previous sentence by: Your photos and documents are kept by the app on your device; see “Android backup” below.] The app itself sends nothing about you to the developer. Google Play gives the developer aggregated, non-identifying statistics about installs and crashes, under Google's own privacy policy.

What the app handles on your device
- The photos you add, from your device or from Google Photos, with their file names.
- The pages you compose: layout and text.
- An automatic save of your work in progress, kept in the app's private storage so that you find it again at the next start.
- The document files (.a4p) and PDF files you save, in the place you choose. A document file contains a copy of the photos used in it (photos from Google Photos are stored at reduced size[; engineer to confirm whether photos from the device are reduced too]), their file names and, for photos that came from Google Photos, Google's identifier of each photo. Anyone you give the file to receives them too.
The app does not send any of this to the developer. When you print, the page is handed to the Android print service and the printer you choose; when you save a file, it goes to the location you choose, which may be an online storage service. These are governed by those services.

Android backup
[Keep ONE of the two sentences. If backup is excluded and tested: The app's data is excluded from Android's cloud backup and from device-to-device transfer. / If backup stays enabled: If backup is turned on in your Android settings and the app's data is under Android's size limit, Android may include it, photos included, in the backup of your own Google account, and may copy it when you move to a new device.]

Google Photos
If you choose “Add from Google Photos”, Google asks you to allow A4 Photos to see the photos you select. The app asks for this single permission and never for your name, e-mail address or the rest of your library.
- What the app accesses: only the photos you select in Google's own selection screen, with their file name, type, date, dimensions (width and height) and Google's identifier of each photo.
- How it is used: the photos are downloaded from Google straight to your device and placed in your photo list so that you can put them on your pages. Nothing else is done with them.
- Where it is stored: on your device only, as described above. [If Android backup is kept: in the app's storage on your device; see “Android backup” above.]
- Sharing: none. The app does not transfer this data to the developer or to any third party.
- The access key that Google gives the app is used only to talk to Google and is never sent anywhere else. The app itself keeps it in memory only; on Android, Google Play services, a Google component of your device, keeps and renews it for as long as you leave the access in place.
A4 Photos' use of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. The use of information received from Photos APIs will adhere to the Google User Data Policy, including the Limited Use requirements. [Re-copy both sentences from https://developers.google.com/photos/support/api-policy on publication day.]
When you use this option your device talks directly to Google; Google's privacy policy applies to that exchange: https://policies.google.com/privacy

Keeping and deleting your data
Your data stays until you remove it. You can: remove photos from the list in the app; start a new document [engineer to confirm what each of these two actions deletes and when, then word precisely, for example: “they are removed from the app's storage at the next automatic save”]; delete the files you saved; clear the app's storage in Android settings or uninstall the app[only if backup is excluded and tested: , which erases everything the app kept]. To withdraw the Google Photos access, press “Disconnect” in the app or remove A4 Photos at https://myaccount.google.com/permissions . The developer holds no copy of anything, so there is nothing to delete on his side.

Security
The app's storage is private to the app on your device. All exchanges with Google use encrypted connections (HTTPS).

Children
A4 Photos is a general-purpose tool and is not directed at children. The app collects no data from anyone.

This website and e-mail
This website is hosted by [hosting provider], which, like any web host, records technical data such as IP addresses in its server logs. The site uses no cookies and no analytics. If you write to the contact address, your message and e-mail address are used only to answer you and are then deleted. [During the test phase only: Testers' e-mail addresses and feedback are used only to run the test and to answer Google's questions about it, and are deleted once the app is published.]

Your rights
You may ask at any time what data the developer holds about you (normally none) and have it corrected or deleted: write to [contact e-mail]. You may also contact the Swiss Federal Data Protection and Information Commissioner or your local data protection authority.

Changes
If this policy changes, the new version is published on this page with its date. If the app ever started to handle Google user data differently, you would be asked again before that happens.

Français : [URL of the French version]

### Page d'accueil – français

A4 Photos
Mettez vos photos en page sur des feuilles A4, puis imprimez-les ou exportez un PDF.

A4 Photos est une application Android gratuite pour téléphones, tablettes et Chromebooks [garder « tablettes » seulement après l'essai sur émulateur de tablette]. Vous ajoutez des photos, vous les disposez sur une page A4 en portrait ou en paysage (déplacer, redimensionner, pivoter, recadrer, superposer), vous ajoutez du texte, puis vous imprimez le résultat ou l'exportez en PDF. Le document s'enregistre dans un fichier que vous pouvez rouvrir plus tard.

Pourquoi l'application demande l'accès à Google Photos
Vous pouvez ajouter des photos depuis votre appareil ou les choisir dans votre bibliothèque Google Photos. Dans ce second cas, Google vous demande d'autoriser A4 Photos à voir les photos que vous sélectionnez, et elles seules. L'application les télécharge sur votre appareil pour que vous puissiez les poser sur vos pages. Elle ne demande rien d'autre : ni votre nom, ni votre adresse e-mail, ni le reste de votre bibliothèque. L'application fonctionne aussi sans Google Photos.

Vos données
Pas de compte, pas de publicité, pas de suivi, pas de serveur. Photos et documents restent sur votre appareil. [Si la sauvegarde Android est conservée : Photos et documents sont conservés par l'application sur votre appareil ; la sauvegarde d'Android peut les copier dans votre compte Google, voir la politique de confidentialité.] Lisez la politique de confidentialité : [URL de la politique].
L'utilisation par A4 Photos des informations reçues des API Google respecte les règles de Google relatives aux données utilisateur des services API, y compris les exigences d'utilisation limitée. Déclaration dans les termes de Google : “A4 Photos' use of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. The use of information received from Photos APIs will adhere to the Google User Data Policy, including the Limited Use requirements.”

Gérer et supprimer vos données
Retirez une photo de la liste dans l'application, ou commencez un nouveau document [formulation à ajuster quand l'ingénieur aura confirmé ce que ces actions suppriment et à quel moment]. Supprimez les fichiers enregistrés avec votre gestionnaire de fichiers. Pour tout effacer : [chemin de menu vérifié sur le Pixel et le Chromebook, par exemple Paramètres Android > Applications > A4 Photos > Espace de stockage > Effacer les données], ou désinstallez l'application. Pour retirer l'accès à Google Photos : « Se déconnecter » dans l'application, ou https://myaccount.google.com/permissions .

Obtenir l'application : [lien Google Play en texte simple, ajouté quand la fiche sera en ligne]
Contact : [e-mail de contact]. Publiée par [nom du propriétaire], Suisse.
English: [URL de la page anglaise]
Google Photos, Google Play, Android et Chromebook sont des marques de Google LLC. A4 Photos n'est ni affiliée à Google ni approuvée par Google.

### Page d'accueil – anglais

A4 Photos
Lay out your photos on A4 pages, then print them or export a PDF.

A4 Photos is a free Android app for phones, tablets and Chromebooks [keep “tablets” only after the tablet emulator test]. You add photos, arrange them on an A4 page in portrait or landscape (move, resize, rotate, crop, overlap), add text, and print the result or export it as a PDF. Your document can be saved as a file and reopened later.

Why the app asks for access to Google Photos
You can add photos from your device, or choose them in your Google Photos library. For the second option, Google asks you to allow A4 Photos to see the photos you select, and only those. The app downloads them to your device so that you can place them on your pages. It asks for nothing else: not your name, not your e-mail address, not the rest of your library. The app works without Google Photos too.

Your data
No account, no ads, no tracking, no server. Photos and documents stay on your device. [If Android backup is kept: Photos and documents are kept by the app on your device; Android's own backup may copy them to your Google account, see the Privacy Policy.] Read the Privacy Policy: [policy URL, identical to the one on the consent screen].
A4 Photos' use of information received from Google APIs will adhere to the Google API Services User Data Policy (https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. The use of information received from Photos APIs will adhere to the Google User Data Policy, including the Limited Use requirements.

How to manage and delete your data
Remove a photo from the list in the app, or start a new document [wording to be adjusted once the engineer has confirmed what these actions delete and when]. Delete saved files with your file manager. To erase everything the app keeps: [menu path checked on the Pixel and the Chromebook, for example Android Settings > Apps > A4 Photos > Storage > Clear storage], or uninstall the app. To withdraw the Google Photos access: “Disconnect” in the app, or https://myaccount.google.com/permissions .

Get the app: [Google Play link, plain text link, added once the listing is live]
Contact: [contact e-mail]. Published by [owner's name], Switzerland.
Français : [URL of the French page]
Google Photos, Google Play, Android and Chromebook are trademarks of Google LLC. A4 Photos is not affiliated with or endorsed by Google.

### Invitation aux testeurs – français

Bonjour [prénom],

J'ai créé ma première application Android, A4 Photos : elle sert à disposer des photos sur une page A4, à ajouter du texte, puis à imprimer ou à exporter un PDF. Avant de pouvoir la publier, Google m'impose un test avec au moins 12 personnes inscrites pendant 14 jours d'affilée. Veux-tu en faire partie ?

Ce qu'il te faut : un téléphone ou une tablette sous Android 7 ou plus récent, ou un Chromebook, et un compte Google personnel d'adulte (pas un compte d'école ou d'employeur, qui bloque souvent les tests).

Ce que je te demande :
1) me donner l'adresse du compte Google utilisé sur cet appareil et le pays de ton compte Google Play (ton adresse et tes retours servent uniquement à mener le test et à répondre aux questions de Google à son sujet ; je les supprime une fois l'application publiée) ;
2) ouvrir le lien que je t'enverrai, accepter le test, installer l'application depuis Google Play et me confirmer que l'installation a marché ;
3) l'essayer une dizaine de minutes : ajouter une photo de l'appareil et une photo de Google Photos, composer une page, l'exporter en PDF ou l'imprimer ;
4) me dire en deux lignes ce qui t'a gêné ou plu, en répondant à ce message ;
5) rester inscrit(e) au test au moins 14 jours, sans le quitter, et rouvrir l'application deux ou trois fois.

L'application est gratuite, sans publicité et sans compte ; tes photos restent sur ton appareil [si la sauvegarde Android est conservée : l'application garde tes photos sur ton appareil et n'envoie rien au développeur]. Quand tu choisiras Google Photos, Google affichera peut-être un avertissement indiquant que l'application n'est pas encore validée, ou te redemandera ton accord au bout d'une semaine : c'est normal pendant le test, la validation par Google est en cours.

Merci beaucoup !
[prénom du propriétaire]

### Invitation aux testeurs – anglais

Hi [first name],

I have built my first Android app, A4 Photos: you arrange photos on an A4 page, add text, then print it or export a PDF. Before it can be published, Google requires a test with at least 12 people who stay enrolled for 14 days in a row. Would you be one of them?

What you need: a phone or tablet running Android 7 or later, or a Chromebook, and a personal adult Google account (not a school or work account, which often blocks tests).

What I ask:
1) tell me the address of the Google account used on that device and the country of your Google Play account (your address and your feedback are used only to run the test and to answer Google's questions about it; I delete them once the app is published);
2) open the link I will send, accept the test, install the app from Google Play and confirm to me that the install worked;
3) try it for ten minutes: add one photo from the device and one from Google Photos, compose a page, export a PDF or print it;
4) tell me in two lines what bothered you or what you liked, by replying to this message;
5) stay enrolled for at least 14 days without leaving the test, and open the app again two or three times.

The app is free, with no ads and no account; your photos stay on your device [if Android backup is kept: the app keeps your photos on your device and sends nothing to the developer]. When you choose Google Photos, Google may show a warning saying the app is not verified yet, or ask you to confirm the access again after a week: that is expected during the test, Google's verification is in progress.

Thank you!
[owner's first name]

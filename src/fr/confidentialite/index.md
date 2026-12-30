---
title: Politique de confidentialité
description: Ce que l’app Barking conserve, ce qui quitte votre iPhone et qui peut voir quoi. En bref, NakoCorp n’a rien à lire.
lang: fr
altUrl: /en/privacy/
eyebrow: confidentialité
layout: layouts/page.njk
permalink: /fr/confidentialite/
updated: 2026-12-30
---

Cette politique couvre l’app Barking pour iPhone et les services réseau que NakoCorp exploite pour elle (nœuds relais et relais de notifications). Barking est un logiciel libre sous AGPL-3.0 : chaque affirmation ci-dessous peut être vérifiée dans [le code source](https://github.com/nakocorp/barking).

Barking est un prototype. Il n’a pas fait l’objet d’un audit externe. Ne vous y fiez pas encore pour des communications sensibles.

## En bref

- Pas de compte, pas de numéro de téléphone, pas d’adresse e-mail. Votre identité est une paire de clés créée sur votre iPhone.
- Les messages sont chiffrés de bout en bout. Les nœuds ne transportent que des paquets scellés et ne voient jamais qui les envoie ni ce qu’ils disent.
- Chaque message est signé par l’appareil qui l’envoie : son destinataire peut prouver qui l’a écrit, par exemple à NakoCorp dans un signalement.
- Pas de publicité, pas de pistage, pas de statistiques d’usage, pas de rapports de plantage, aucun SDK tiers.
- Un seul service tiers, facultatif : les GIF, stickers, clips et memes viennent de Klipy, une entreprise américaine. Il reste désactivé tant que vous ne l’activez pas. Voir [Klipy](#klipy-gif-stickers-clips-et-memes).
- Quand aucun relais ne répond, l’app peut télécharger une liste de secours de relais sur nakocorp.com. GitHub, qui héberge le site, voit alors votre adresse IP. Vous pouvez désactiver ce téléchargement. Voir [La liste de secours](#la-liste-de-secours).
- NakoCorp ne garde aucune trace de vos contacts, de vos messages ni de votre appareil. Un signalement que vous envoyez fait exception : voir [Ce que NakoCorp collecte](#ce-que-nakocorp-collecte).

## Ce qui reste sur votre iPhone

Vos contacts, vos messages, vos clés et le journal de l’app sont stockés dans une base de données sur votre iPhone, chiffrée avec SQLCipher. Sa clé est protégée par la Secure Enclave de l’iPhone quand l’appareil en a une, sinon par le trousseau, et reste liée à cet appareil.

- La base est exclue des sauvegardes iCloud et sur ordinateur.
- Le journal affiché dans l’écran Transparence (ce que l’app a fait et les chemins pris par les messages) est conservé 30 jours sur l’iPhone et n’est jamais envoyé.
- Votre phrase de récupération (24 mots) est affichée une seule fois et l’app ne la conserve pas. Si vous l’exportez en PDF, le fichier est chiffré avec le mot de passe de votre choix.
- **Effacer Barking** (Réglages › Sécurité) supprime de l’iPhone la base, les clés et les fichiers de l’app. Vos contacts n’en sont pas avertis.

## Ce qui quitte votre iPhone

**Votre carte de contact.** Quand vous partagez votre code ou votre lien, la personne reçoit votre nom affiché, les clés publiques de vos appareils et leurs paquets de clés. Vous choisissez qui la reçoit. Elle ne contient ni numéro de téléphone ni adresse e-mail.

**Les messages.** Chaque message est chiffré pour chacun des appareils du destinataire (échange de clés PQXDH, puis Double Ratchet) avant de quitter votre iPhone. Il voyage dans un paquet scellé de taille fixe, déposé dans une boîte aux lettres dont l’identifiant change chaque jour. Un paquet ne contient pas l’identité de l’expéditeur.

**La liste de modération.** L’app demande aux nœuds la liste signée des identités exclues par NakoCorp, environ une fois par heure. Cette demande ne dit rien de vous : toutes les apps la font. Voir la [page Modération](/fr/moderation/).

**Les demandes d’admission.** Une fois par jour, l’app demande au guichet d’admission de NakoCorp un lot de 128 jetons, en passant par un nœud qu’elle utilise déjà, et chaque message qu’elle envoie en porte un. La demande est signée par votre appareil, si bien que le guichet sait quelle identité demande, et scellée pour le guichet, si bien que le nœud qui la transmet ne peut pas la lire. Les jetons sont signés à l’aveugle : le guichet ne peut pas les reconnaître ensuite, et un nœud qui reçoit un message apprend seulement qu’il vient d’une identité que NakoCorp n’a pas exclue. Voir la [page Modération](/fr/moderation/).

**Les accusés de réception.** Quand un message arrive, l’app du destinataire publie un accusé qui prouve la remise sans révéler qui l’a reçu. Votre contact voit alors « Reçu ». Il n’y a ni accusé de lecture ni indicateur de saisie.

**Les jetons de notification.** Si les notifications instantanées sont activées, votre iPhone scelle son jeton de notification Apple pour que seul le relais de notifications puisse l’ouvrir, et confie ce jeton scellé à un nœud. Vous pouvez désactiver les notifications instantanées dans Réglages › Notifications. Les messages arrivent alors à l’ouverture de l’app ou lors d’une actualisation d’iOS.

**La liste de secours.** Seulement quand aucun relais ne répond, l’app peut contacter nakocorp.com. Voir [plus bas](#la-liste-de-secours).

## Qui voit quoi

**Les nœuds** (relais) stockent les paquets scellés 7 jours au plus, ainsi que l’accusé indiquant qu’un paquet est arrivé. Comme tout serveur sur internet, un nœud voit l’adresse IP depuis laquelle votre iPhone se connecte. Les nœuds n’utilisent les adresses qu’en mémoire, pour limiter les abus, le temps de la connexion : ils ne les écrivent ni sur disque ni dans leurs journaux. Leurs journaux ne contiennent ni adresse, ni boîte aux lettres, ni message.

**Le relais de notifications** (`barking-push`) n’ouvre un jeton scellé que pour demander à Apple de réveiller un iPhone. Il ne stocke rien : ni jeton, ni adresse, ni boîte aux lettres. Pour limiter les abus, il garde en mémoire, une heure au plus, une empreinte du jeton.

**Apple** achemine la notification. Apple voit qu’un iPhone reçoit une notification Barking, jamais son contenu : la notification indique seulement « Nouveau message ». L’app déchiffre ensuite le message sur l’iPhone pour afficher le nom de l’expéditeur ou le texte, selon votre réglage d’aperçu. Avec le verrouillage de l’app, les notifications indiquent toujours « Nouveau message ».

**La personne à qui vous écrivez** peut prouver que vous avez écrit un message : chaque message porte la signature de l’appareil qui l’a envoyé, vérifiée à l’arrivée. Barking permettait autrefois à chacun de nier un message après coup ; ce n’est plus le cas, pour qu’un signalement puisse être vérifié.

**Le guichet d’admission**, exploité par NakoCorp, voit chaque jour quelles identités et quels appareils demandent des jetons, et combien de lots de 128 ils prennent. Il ne voit ni adresse IP, ni contact, ni boîte aux lettres, ni l’usage des jetons. Il n’en écrit rien : il garde ses compteurs en mémoire pour la journée seulement et ne journalise que des totaux.

**GitHub Pages**, qui héberge nakocorp.com, voit l’adresse de chaque nœud qui relève la liste de modération ou la liste de secours des relais. Il voit l’adresse IP de votre iPhone quand l’app télécharge elle-même cette liste de relais.

**Aucun d’eux ne voit l’expéditeur ni le contenu.** Une limite demeure : un nœud qui coopère avec le relais de notifications ou avec Apple pourrait relier une boîte aux lettres à un iPhone. Désactiver les notifications instantanées l’empêche.

## La liste de secours

Cette section concerne les versions de l’app postérieures à la 0.17.

Barking a besoin d’un relais pour envoyer et recevoir des messages. Pour que l’app puisse en trouver d’autres quand aucun de ceux qu’elle connaît ne répond, NakoCorp publie une liste signée de relais. En général, l’app la reçoit des relais eux-mêmes, environ une fois par jour. Le relais voit alors que vous demandez la liste et laquelle vous détenez déjà, en plus de votre adresse IP, qu’il voit de toute façon.

Si aucun relais ne répond, pas même ceux de la liste que l’app détient déjà, l’app télécharge la liste sur www.nakocorp.com, en HTTPS. Elle ne le fait que lorsqu’elle est ouverte, au plus toutes les 6 heures après une liste valide et toutes les 15 minutes après un échec. L’app se connecte ensuite aux relais de la liste, qui voient votre adresse IP, comme tout relais.

- **GitHub**, qui héberge le site, voit votre adresse IP, qui révèle votre localisation approximative, et le moment de la demande. Il peut en déduire que vous utilisez Barking. GitHub [journalise les adresses IP des visiteurs des sites qu’il héberge, à des fins de sécurité](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) (en anglais).
- **Votre réseau** et votre résolveur DNS peuvent voir que votre iPhone cherche www.nakocorp.com.
- **La demande** dit seulement « Barking ». Elle ne contient ni nom, ni identifiant Barking, ni version de l’app, ni cookie, ni contact, ni message.
- **NakoCorp** ne reçoit pas votre adresse IP : GitHub ne nous la transmet pas.

**Hors de l’Union européenne.** GitHub est une entreprise établie aux États-Unis. [La déclaration de confidentialité de GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) (en anglais) s’applique à ce qu’il reçoit.

Ce téléchargement est **activé par défaut**, car il ne sert que lorsque rien d’autre ne répond. Pour le désactiver, ouvrez l’onglet Réseau et désactivez **Liste de secours** : l’app ne contacte alors jamais le site et ne reçoit la liste que des relais. Le réglage ne vaut que pour cet iPhone. L’écran Transparence compte, jour par jour, combien de fois cet iPhone a contacté le site, et garde ce compte 90 jours sur l’iPhone.

## Klipy : GIF, stickers, clips et memes

Les GIF, stickers, clips et memes que vous pouvez envoyer dans Barking viennent de Klipy, une entreprise établie aux États-Unis. L’app n’embarque aucun code de Klipy : elle appelle le service de Klipy en HTTPS. Cette fonction est **désactivée par défaut**, et tant qu’elle l’est, Barking ne contacte jamais Klipy.

Vous l’activez dans Réglages › Médias, après un avertissement qui dit ce qui suit. Le réglage s’applique à tous vos appareils liés. Une fois la fonction activée, votre iPhone se connecte directement à Klipy, sans passer par NakoCorp ni par les nœuds, et Klipy reçoit :

- votre adresse IP, qui révèle votre localisation approximative ;
- les recherches que vous tapez ;
- les éléments que vous envoyez et affichez, et à quel moment.

En recoupant ces requêtes, Klipy peut déduire avec qui vous les échangez. Si un seul des deux correspondants a activé les médias, Klipy ne voit que son côté de l’échange.

Barking n’envoie à Klipy ni nom, ni identifiant Barking, ni contact, ni message. Un message avec un GIF ne contient que l’identifiant de l’élément chez Klipy et sa taille, scellés comme tout autre message : les nœuds ne voient rien de plus.

Quand vous recevez un élément alors que les médias sont désactivés, l’app affiche un emplacement vide et ne demande rien. Avec les médias activés et le **chargement automatique** désactivé (le réglage par défaut), chaque élément d’une conversation n’est demandé à Klipy que lorsque vous le touchez.

**Hors de l’Union européenne.** Ces données partent chez Klipy, aux États-Unis. NakoCorp ne les reçoit pas et ne contrôle ni ce que Klipy en fait ni combien de temps Klipy les conserve : [la politique de confidentialité de Klipy](https://klipy.com/support/privacy-policy) s’applique.

Vous pouvez désactiver les médias à tout moment dans Réglages › Médias. L’écran Transparence compte, jour par jour, combien de fois cet iPhone a contacté Klipy, sans ce qui a été cherché ou affiché.

## Ce que NakoCorp collecte

Rien sur votre usage de Barking, sauf si vous signalez quelqu’un. Le guichet d’admission voit chaque jour quelles identités demandent des jetons, comme décrit plus haut, et l’oublie avec la journée. NakoCorp n’a ni base de comptes, ni copie de vos contacts ou de vos messages, ni statistiques d’usage. L’étiquette de confidentialité de l’App Store indique trois éléments, qui ne sont ni liés à votre identité ni utilisés pour vous suivre : un identifiant de l’appareil, c’est-à-dire le jeton de notification scellé décrit plus haut ; l’historique des recherches, c’est-à-dire ce que vous tapez dans la recherche de médias, transmis à Klipy seulement si vous avez activé les médias ; et d’autres données, c’est-à-dire l’adresse IP que GitHub reçoit si l’app télécharge la [liste de secours](#la-liste-de-secours).

**Un signalement.** Quand vous signalez un contact et envoyez l’e-mail, NakoCorp reçoit votre code, la carte du contact (son nom et les clés publiques de ses appareils), le motif, et le texte des messages que vous avez choisis, avec leurs dates. Jamais une photo, une vidéo ni un fichier. Nous ne l’utilisons que pour traiter le signalement. S’il conduit à une exclusion, nous le gardons tant qu’elle dure et peut être contestée ; sinon nous le supprimons une fois le signalement traité. La personne signalée n’apprend jamais qui l’a signalée.

**La liste de modération.** Pour chaque identité exclue, NakoCorp publie un haché de cette identité et le jour de la décision, dans une liste signée que chacun peut lire, décrite sur la [page Modération](/fr/moderation/). Qui connaît le code d’une identité peut vérifier si elle est exclue.

**Un recours.** Si vous contestez une exclusion, votre e-mail contient une déclaration signée par votre appareil. Nous ne l’utilisons, avec votre adresse, que pour vous répondre.

Si vous écrivez à [support@nakocorp.com](mailto:support@nakocorp.com), nous utilisons votre adresse e-mail et votre message uniquement pour vous répondre, et les supprimons une fois votre demande réglée.

## Ce site

www.nakocorp.com n’utilise ni cookies, ni statistiques, ni publicité. Il retient votre langue, votre thème et les articles du blog que vous avez lus dans le stockage local de votre navigateur ; rien de cela ne quitte votre navigateur. Le site est hébergé par GitHub Pages, qui reçoit votre adresse IP pour servir les pages. Le site héberge ses polices lui-même : aucun service de polices ne reçoit votre adresse IP.

## Vos droits

Le RGPD vous permet de demander l’accès à vos données personnelles, leur rectification ou leur effacement, ou de vous opposer à leur traitement. Comme NakoCorp ne détient aucune donnée sur votre usage de l’app, hormis un signalement que vous avez envoyé, il n’y a en général rien à vous transmettre : vos données sont sur votre iPhone, et **Effacer Barking** les supprime. Pour les données que Klipy reçoit si vous avez activé les médias, adressez-vous à Klipy. Pour votre adresse IP quand l’app contacte notre site, adressez-vous à GitHub. Pour toute question, écrivez à [support@nakocorp.com](mailto:support@nakocorp.com). Vous pouvez aussi adresser une réclamation à la CNIL (cnil.fr) ou à votre autorité de protection des données.

## Enfants

Barking ne s’adresse pas aux enfants.

## Modifications

Nous mettrons cette page à jour quand l’app ou les services changeront ce qu’ils traitent. La date en haut indique la dernière modification. L’historique de cette page est public dans [le dépôt du site](https://github.com/nakocorp/website).

## Contact

NakoCorp, France. [support@nakocorp.com](mailto:support@nakocorp.com)

Voir aussi les [conditions d’utilisation](/fr/conditions/).

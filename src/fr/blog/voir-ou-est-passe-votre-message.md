---
title: Voir où est passé votre message
description: "Barking tient sur votre téléphone le trajet de chaque message et montre ce que chaque relais a pu voir : un paquet scellé, une boîte du jour, une IP."
date: 2026-12-03T10:00:00+01:00
translationKey: see-where-it-went
tags: [barking, transparency, ios, privacy]
barking: true
draft: false
cta: Ouvrez les détails d’un message dans l’app, ou lancez barking log sur deux profils de test, et dites-nous sur GitHub ce qui manque à « A pu voir ».
---
## La plupart des apps vous demandent de les croire

Une messagerie montre en général deux coches et vous demande de croire le reste. Barking montre le chemin du message. Sur l’iPhone, gardez le doigt sur un message, touchez **Détails**, et la feuille liste chaque étape que ce téléphone a vue : scellé, déposé sur un relais, reçu. Sous chaque relais, une ligne commence par **A pu voir :** et dit ce que ce relais a reçu.

Barking note chaque étape sur votre appareil, et seulement là. Pour chaque relais, l’app montre ce qu’il a pu voir : un paquet scellé d’une taille donnée, pour une boîte aux lettres qui change chaque jour, et l’adresse IP de qui l’a déposé.

La transparence, dans Barking, veut dire trois choses : le code et le protocole sont ouverts, chaque message montre son trajet, et chaque intermédiaire sur ce trajet est nommé avec ce qu’il a pu voir. Les deux dernières sont calculées et gardées sur votre téléphone. Aucun serveur ne surveille vos messages à votre place.

Tout ce qui suit a été vérifié sur Barking [v0.10.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.10.0) (commit `480dc24`). Les captures viennent de l’app iOS compilée à ce tag et lancée dans le simulateur, avec les données de test de ses propres tests d’interface : vous, un contact nommé Sam, quelques messages. L’identifiant de relais `K7QX2M4A` fait partie de ces données de test. L’app iOS est en test privé, sur un TestFlight qui n’est pas ouvert au public.

## Un registre de trajet qui ne quitte jamais le téléphone

Le cœur Rust garde, pour chaque message, une liste d’étapes dans une table nommée `route_steps`, dans la même base SQLCipher chiffrée que vos messages. Il existe [six sortes d’étapes](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L12-L29) :

| Étape | Écrite par | Quand |
|---|---|---|
| `Sealed` | le cœur | le paquet est scellé pour un appareil de votre contact, avec sa taille |
| `OwnCopy` | le cœur | une copie est scellée pour un de vos autres appareils |
| `Deposited` | le client réseau | un relais accepte le paquet |
| `Fetched` | le client réseau | le paquet est relevé sur un relais |
| `Opened` | le cœur | un paquet reçu est déchiffré |
| `AckVerified` | le cœur | l’accusé signé d’un paquet envoyé est vérifié |

Un relais est noté par son identifiant court, les 8 premiers caractères de son identifiant de nœud, comme `K7QX2M4A`. Le cœur [refuse tout le reste](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L99-L105) : le registre ne peut contenir ni adresse IP ni nom d’hôte.

Le client réseau n’a le droit d’écrire que deux étapes, et le cœur filtre même celles-là. [`record_route`](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L129-L157) accepte `Deposited` et `Fetched`, rien d’autre. Il écarte `Deposited` pour un paquet reçu, et `Fetched` pour un paquet envoyé. Un dépôt est noté [dès que le relais l’accepte](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-net/src/sync.rs#L1548) ; les relèves d’une synchro sont notées [à sa fin](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-net/src/sync.rs#L1088-L1095).

Les étapes sont effacées au bout de [30 jours](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/store/mod.rs#L701), avec le journal de transparence. Une livraison garde ses propres heures (`sealed_at`, `deposited_at`, `acked_at`, `expired_at`), si bien que l’état d’un vieux message reste juste après la purge. Le trajet n’est jamais synchronisé entre vos appareils. Un iPad lié à votre compte connaît son propre trajet, pas celui de votre iPhone.

## Ce que voit l’expéditeur

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/sent-sheet-fr-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="La feuille Détails d’un message envoyé à Sam, à l’état Reçu. Sous Acheminement : Scellé et enregistré sur cet iPhone, 2 appareils, 16 Ko ; Déposé sur le relais K7QX2M4A, avec sa ligne A pu voir ; Reçu sur 1 de ses 2 appareils ; Reçu sur tous ses appareils, pas encore. En dessous, les appareils de Sam : l’iPhone l’a reçu, l’iPad est sur le réseau, puis le bloc qui dit que personne d’autre que Sam et toi ne peut le lire.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/sent-sheet-fr-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="La même feuille Détails d’un message envoyé à Sam, en thème sombre.">
<figcaption>La feuille d’un message envoyé. Un point plein est une étape passée ; un anneau, une étape à venir.</figcaption>
</figure>

La feuille s’ouvre sur votre message et une rangée d’états, l’état courant mis en avant. Un message envoyé est dans l’un de ces quatre états :

- **En attente** : aucun relais ne l’a encore accepté. Il n’est que sur cet iPhone.
- **Sur le réseau** : au moins un relais l’a accepté.
- **Reçu** : un accusé signé est revenu d’au moins un appareil de votre contact.
- **Non distribué** : il a expiré avant qu’un appareil le confirme.

Il n’y a pas d’état « lu ».

Sous **Acheminement**, la frise se lit de haut en bas. « Scellé et enregistré sur cet iPhone » vient d’abord, avec le nombre d’appareils de votre contact et la taille du paquet. Puis [une ligne par relais](https://github.com/NaKoCorp/Barking/blob/v0.10.0/apple/Barking/Features/Conversation/MessageSheetModel.swift#L382-L395), dans l’ordre du premier dépôt : « Déposé sur le relais K7QX2M4A », son heure, et la ligne A pu voir. Puis « Reçu sur 1 de ses 2 appareils » quand un appareil de Sam a répondu, et un anneau pour ce qui reste à venir : « Reçu sur tous ses appareils ». Tant que le paquet peut encore être relevé, cet anneau dit jusqu’à quand : « Il attend sur les relais jusqu’au » une date, 7 jours après le scellement.

Sous la frise, chaque appareil de Sam a sa ligne, avec son état et son heure : sur la capture, l’iPhone l’a reçu et l’iPad ne l’a pas encore relevé. Si vous avez d’autres appareils liés, une ligne de plus dit quand leur copie est partie : « Copie pour tes autres appareils : partie à 14:02. » Un bloc sombre ferme la feuille : « // personne d’autre que Sam et toi ne peut le lire », avec trois étiquettes, PQXDH, Double Ratchet et expéditeur masqué.

Un message qui finit **Non distribué** dit pourquoi. Soit « Expiré avant qu’un relais l’accepte. Il n’a jamais quitté cet iPhone. », soit « Aucun appareil de Sam ne l’a relevé en 7 jours. Le relais l’a effacé. » Un bouton **Réessayer** le renvoie.

## Ce que voit le destinataire

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/received-sheet-fr-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="La feuille Détails d’un message reçu de Sam. Sous Acheminement, trois arrêts sur une ligne pointillée : Téléphone de Sam, écrit et chiffré, a pu tout voir car c’est l’expéditeur ; Relais internet K7QX2M4A, relevé, a pu voir un paquet scellé pour une boîte aux lettres qui change chaque jour ; iPhone, déchiffré, accusé en attente, a pu tout voir car c’est le destinataire. En dessous, le bloc qui dit que personne d’autre que Sam et toi ne peut le lire.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/received-sheet-fr-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="La même feuille Détails d’un message reçu de Sam, en thème sombre.">
<figcaption>La feuille d’un message reçu : son trajet, tel que cet iPhone l’a noté. Le texte et le trajet sont les données de test des tests d’interface de l’app.</figcaption>
</figure>

Un message reçu n’a pas d’état d’acheminement à montrer. Sa feuille montre le trajet à la place, en [arrêts sur une ligne pointillée](https://github.com/NaKoCorp/Barking/blob/v0.10.0/apple/Barking/Features/Conversation/PathModel.swift#L145-L161) :

1. **Téléphone de Sam**, écrit et chiffré. A pu voir : tout : c’est l’expéditeur.
2. **Relais internet · K7QX2M4A**, relevé à une heure donnée. A pu voir : un paquet scellé pour une boîte aux lettres qui change chaque jour. Ni l’expéditeur, ni le texte. L’adresse IP de qui l’a relevé.
3. **Cet iPhone**, sous son nom : déchiffré à une heure donnée, « accusé en attente ». A pu voir : tout : c’est le destinataire.

« Accusé en attente » est une formulation honnête. L’accusé part avec la prochaine synchro, et l’app ne peut pas savoir quand elle aura lieu : elle n’affiche donc pas une heure qu’elle devrait deviner.

Le même bloc sombre ferme la feuille. Sous la bulle, dans la conversation, un petit badge comme « Internet · 1 relais » ouvre le même trajet.

## Ce que chaque relais a pu voir, et ce qu’il n’a pas pu voir

Les lignes A pu voir sont courtes à dessein. Chaque morceau renvoie à un mécanisme :

| L’app dit | Parce que |
|---|---|
| un paquet scellé de 1 Ko | Un relais stocke des octets, il sait donc combien. L’app arrondit en kilo-octets entiers de 1 024 octets, 1 Ko au moins. |
| pour une boîte aux lettres qui change chaque jour | La boîte est recalculée chaque jour, comme l’explique [Cacher qui parle à qui](/fr/blog/cacher-qui-parle-a-qui/). Un relais ne peut pas suivre une conversation d’un jour à l’autre par sa boîte. |
| Ni l’expéditeur, ni le texte | Le texte est chiffré de bout en bout, et l’expéditeur est caché dans la partie scellée : le relais n’a aucun champ où le lire. |
| L’adresse IP de qui l’a déposé | Un relais voit la connexion réseau qui lui remet le paquet. Barking ne masque pas les adresses IP aujourd’hui. |

La ligne de commande dit la même chose plus longuement. Chaque entrée de `barking log` détaille ce que voient les relais (le texte est en anglais). Deux lignes d’un échange de test entre deux profils avec la CLI v0.10.0, coupées là où c’est indiqué :

```text
[2026-12-03 22:04:59] Encrypted packet of 245 bytes (small tier), expires on 2026-12-10 22:00 UTC. The mailbox is temporary: it changes every day and does not reveal your contact's real identity. Relays see: the size, the type (message or acknowledgement), the hop count, a packet identifier, the mailbox, the expiry. They do not see: who you are, whom you are writing to, the content.
[2026-12-03 22:05:00] Your packet 9038549f has arrived: the acknowledgement has been verified. Relays see: the size, the type (message or acknowledgement), the hop count, a packet identifier, the mailbox, the expiry. […]
```

Les couches d’un paquet, la connexion, l’en-tête en clair et le contenu scellé, sont dessinées dans [Ne faites confiance à aucun nœud. Pas même aux nôtres.](/fr/blog/aucun-noeud-de-confiance/#ce-qu-un-relais-voit)

A pu voir décrit ce qu’un relais reçoit, pas ce qu’il garde. Un relais malhonnête peut noter la taille, l’adresse IP et l’heure, et les garder au-delà de la vie du paquet. L’app ne peut pas le vérifier de l’extérieur. Cet article liste aussi ce qu’un relais hostile peut faire et ne peut pas faire.

## Ce que le registre ne peut pas savoir

Chaque téléphone ne note que ce à quoi il a pris part. Cela laisse deux angles morts, et ils font partie de la conception.

<figure>
{% diagram "two-views" %}
<figcaption>Un message, deux registres de trajet. Chaque téléphone note sa moitié ; aucun ne voit le relais de l’autre.</figcaption>
</figure>

**L’expéditeur ne voit jamais la relève.** Un relais ne sait pas qui a déposé un paquet, il ne peut donc pas le prévenir qu’il a été relevé. Ce qui revient, c’est l’accusé signé de Sam, que l’expéditeur note comme `AckVerified`. Si une synchro relit un jour un paquet que vous avez envoyé, le cœur écarte exprès l’étape `Fetched`.

**Le destinataire ne voit jamais le dépôt.** Le téléphone de Sam connaît le relais où il a relevé le paquet. Il ne sait pas où vous l’avez déposé, peut-être sur un autre relais qui l’a répliqué. Les relais se partagent les copies d’une boîte, comme le décrit [Livré une fois, effacé partout](/fr/blog/livre-une-fois-efface-partout/).

D’autres choses encore que la feuille ne peut pas montrer :

- **Les messages anciens.** Un message de plus de 30 jours, ou reçu avant cette fonction, affiche « Trajet non enregistré ».
- **La lecture.** Il n’y a pas d’état « lu », et pas d’étape pour lui.
- **Les sauts mesh.** Bluetooth LE, Wi-Fi, LoRa et les passerelles sont prévus, pas livrés. Le code leur garde une place : les nouvelles étapes [s’ajoutent en fin de liste](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-core/src/core/route.rs#L12-L13).

Et le registre ne prouve pas ce qu’un relais a fait. C’est ce que ce téléphone a observé.

## La vue Transparence

<figure class="shot">
<img class="shot-light" src="/assets/blog/see-where-it-went/transparency-fr-light.png" width="720" height="1565" loading="lazy" decoding="async" alt="Réglages, Transparence. La section Où sont mes données liste la base chiffrée sur cet iPhone, la protection de sa clé, rien en clair sur les nœuds où les paquets restent au plus 7 jours, et le journal et les trajets, gardés 30 jours sur cet iPhone et jamais envoyés. En dessous, la section Réveils.">
<img class="shot-dark" src="/assets/blog/see-where-it-went/transparency-fr-dark.png" width="720" height="1565" loading="lazy" decoding="async" alt="Le même écran Transparence en thème sombre.">
<figcaption>Réglages › Transparence. Réveils indique Désactivé : cette version de test n’a pas de relais de réveil.</figcaption>
</figure>

Le même registre, avec tout ce qui l’entoure, se trouve dans **Réglages › Transparence**, dont la ligne dans les Réglages dit « Ce que ce téléphone a fait, et qui a pu le voir » :

- **Journal** : les événements du cœur, groupés par jour. Un filtre bascule entre Tout et **Clés et appareils**, les événements à surveiller en priorité : changements de clé, appareils ajoutés ou retirés, messages illisibles.
- **Où sont mes données** : la base chiffrée sur cet iPhone ; la protection de sa clé (par le Secure Enclave quand le téléphone le permet) ; « Rien en clair sur les nœuds », où les paquets restent [au plus 7 jours](https://github.com/NaKoCorp/Barking/blob/v0.10.0/crates/barking-packet/src/lib.rs#L22) ; et le journal et les trajets, « Gardés 30 jours sur cet iPhone, jamais envoyés. »
- **Réveils** : qui voit quoi quand un push réveille le téléphone, détaillé dans [Des notifications push sans dire à Apple à qui vous parlez](/fr/blog/push-sans-apple/).

Sur un ordinateur, `barking log` affiche le même journal, le plus récent en dernier, 50 entrées par défaut (`--limit` change ce nombre).

Le but de la feuille est que vous puissiez la vérifier. Si une ligne A pu voir oublie quelque chose qu’un relais peut apprendre, ou le dit d’une façon que vous ne suivez pas, ouvrez une issue ou une discussion sur [github.com/NaKoCorp/Barking](https://github.com/NaKoCorp/Barking/issues). La CLI de la [dernière release](https://github.com/NaKoCorp/Barking/releases/latest) suffit pour essayer `barking log` entre deux profils de test.

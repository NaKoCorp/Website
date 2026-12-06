---
title: Des notifications push sans dire à Apple à qui vous parlez
description: "Comment Barking réveille un iPhone par APNs sans que le relais push connaisse la boîte ni l’expéditeur, Apple ne voyant qu’un push Barking."
date: 2026-12-01T10:00:00+01:00
translationKey: push-without-apple
tags: [barking, ios, privacy, push]
barking: true
draft: false
cta: Lancez un nœud qui accepte les réveils, ou relisez le format du jeton scellé et dites-nous où il cède.
updated: 2026-12-06
release:
  version: "0.12.0"
  changes:
    - "**Le jeton de réveil** est désormais scellé vers la clé hybride X25519 + ML-KEM-768 du relais, sous le contexte `barking/v3/push-seal`. Son en-tête en clair fait 1 122 octets, et non plus 34, et un jeton scellé peut atteindre 1 344 octets, et non plus 256. Le schéma du jeton montre l’ancien format ([`push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/push.rs#L1-L43))."
    - "**Un `Wake`** porte au plus 40 jetons, et seules les connexions qui présentent un certificat de nœud peuvent en envoyer. Le relais répond `NodeFull` quand il a perdu un jeton de son côté ; tout ce qui se passe côté appareil reçoit toujours `Ok`."
    - "**Les budgets** se comptent par groupe d’adresses (adresse IPv4 et /24 ; /64, /56 et /48 en IPv6) et par nœud, et le plus strict s’applique. Le relais entier accepte 4 000 jetons par seconde, dont 1 000 réservés aux petits émetteurs ([`limit.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-push/src/limit.rs#L53-L74))."
    - "**L’`apns-collapse-id`** ne vient plus de la boîte : chaque appareil le dérive d’une clé locale, par motif et par jour, si bien qu’Apple voit au plus 2 étiquettes par appareil et par jour. La contrepartie : une bannière récente peut en remplacer une d’une autre conversation."
    - "**Côté opérateur,** la clé du relais se crée avec `barking-push seal-keygen --out <fichier>` et sa partie publique s’affiche avec `seal-public --key <fichier>`. Les identifiants de clé commencent à 3. Étapes : [doc du relais push](https://github.com/NaKoCorp/Barking/blob/v0.12.0/docs/fr/server/push.md)."
---
## Le seul réveil qu’iOS permet

Sur iPhone, Barking réveille l’app par un push Apple sans contenu. Le nœud qui garde votre boîte aux lettres demande le réveil à un relais sans état, avec un jeton que seul ce relais peut ouvrir. L’extension de notification (Notification Service Extension) relève ensuite le message et le déchiffre sur l’iPhone lui-même, dans les 25 secondes qu’iOS lui accorde.

Cette conception vient d’un mur que toute messagerie sans serveur central rencontre sur iOS. L’app ne peut pas garder une connexion ouverte en arrière-plan, il faut donc la réveiller, et iOS offre peu de moyens :

- **`BGAppRefreshTask`** passe quand iOS le décide, parfois des heures plus tard, et jamais après une fermeture forcée de l’app.
- **Les push silencieux** sont freinés. iOS les livre quand bon lui semble.
- **PushKit** est réservé aux appels.
- **Un push visible**, traité par une Notification Service Extension, est le seul réveil fiable. Et seul le détenteur de la clé APNs de l’app peut l’envoyer : son éditeur.

Pour iOS, une pièce centrale est donc inévitable. Barking ne peut pas la supprimer. Il la rend aussi petite et aussi aveugle que possible. Pour l’instant, cette pièce, `barking-push`, est opérée par NakoCorp seul, parce qu’Apple n’envoie de push que pour le compte développeur qui publie l’app. La suite de l’article montre ce que ce relais peut apprendre, et ce qu’il ne peut pas.

Tout ce qui suit a été vérifié sur Barking [v0.9.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.9.0) (commit `c41eddf`). L’app iOS est en test privé, sur un TestFlight qui n’est pas ouvert au public.

## Les nœuds réveillent, pas les expéditeurs

La conception évidente serait que l’expéditeur demande le push. Barking ne le fait pas : le relais verrait alors l’adresse IP de l’expéditeur à côté de l’iPhone du destinataire, soit exactement le lien qu’une messagerie ne doit pas livrer.

À la place, l’iPhone s’abonne chez les nœuds qui gardent ses boîtes. Les boîtes changent chaque jour, comme l’explique [Cacher qui parle à qui](/fr/blog/cacher-qui-parle-a-qui/), donc l’app s’abonne pour chaque jour à venir, [sept jours](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L25) d’avance. Quand un message arrive dans une boîte, le nœud qui la garde demande au relais de réveiller l’iPhone. L’expéditeur n’intervient jamais.

<figure>
{% diagram "wake-path" %}
<figcaption>Les traits pleins portent le message, les pointillés seulement le réveil. L’expéditeur dépose, le nœud demande un réveil, le relais ouvre le jeton et appelle APNs, l’extension relève le message chez le nœud.</figcaption>
</figure>

Un nœud annonce s’il accepte les abonnements dans sa réponse au `Hello`, par un seul indicateur `wake`. L’opérateur peut le couper avec `[wake] enabled = false` ; il est [activé par défaut](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/mod.rs#L47).

Chaque boîte a cinq nœuds responsables, comme le décrit [Une messagerie sans serveur central](/fr/blog/sans-serveur-central/). L’iPhone s’abonne chez [trois d’entre eux](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L30). Le nombre n’a rien d’arbitraire. L’expéditeur dépose ses [trois premières copies](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/plan.rs#L19) chez trois des cinq, et 3 + 3 > 5 : quand l’expéditeur et le destinataire s’accordent sur les cinq, au moins un nœud détient à la fois une copie et un abonnement. Le premier réveil n’attend pas la recopie entre nœuds. Un nœud à qui l’on a demandé un réveil et qui ne l’a pas fait est écarté du plan pendant [24 heures](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-net/src/push.rs#L34).

## Un jeton que seul le relais peut ouvrir

Ce que l’iPhone laisse chez un nœud est un jeton scellé. Dedans, lisible par le relais seul :

- le jeton APNs de l’appareil ;
- l’environnement APNs (production ou sandbox) ;
- une étiquette de 16 octets propre à cette boîte, qui sert à regrouper les notifications ;
- le jour d’expiration du jeton ;
- la raison : un message, ou un accusé.

L’app le scelle vers la clé X25519 du relais avec une clé éphémère neuve, dérive la clé de chiffrement par HKDF-SHA256 sous le contexte `barking/v0/push-seal`, et chiffre avec ChaCha20-Poly1305. L’[en-tête de `push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L1-L9) fige la structure.

<figure>
{% diagram "sealed-token" %}
<figcaption>La structure d’un jeton scellé. Le nœud garde le tout et n’en lit rien au-delà des 34 premiers octets, qui ne disent rien de l’iPhone.</figcaption>
</figure>

Chaque abonnement reçoit un scellement neuf : les trois nœuds d’une boîte ne détiennent jamais le même blob et ne peuvent pas rapprocher leurs abonnements en les comparant. Un jeton APNs fait au plus [128 octets](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L31), un jeton scellé au plus [256](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs#L28) : 203 avec le plus grand jeton APNs, le reste est une réserve.

Le nœud garde la boîte, l’adresse du relais, le blob, une empreinte qui permet à l’app d’annuler l’abonnement, et l’expiration. Aucune adresse IP. Il applique aussi ses propres [règles](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/mod.rs#L24-L32) :

- au plus 4 abonnements par boîte et par sorte ;
- une expiration au plus 9 jours en avant (les 7 jours de vie d’un message, plus un jour pour les accusés et un jour de marge d’horloge) ;
- une preuve de travail par abonnement ;
- au plus un réveil par minute et par abonnement.

## barking-push : un relais sans mémoire

`barking-push` n’a pas de base, n’écrit rien sur disque et ne journalise ni jeton ni adresse IP. Il répond à une seule requête, `Wake`, qui porte au plus [100 jetons scellés](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/msg.rs#L27). Sa réponse est [toujours `Ok`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/server.rs#L494), que le jeton se soit ouvert, ait expiré ou ait échoué chez Apple : un nœud n’apprend rien sur un appareil en demandant.

Avant d’ouvrir quoi que ce soit, le relais prélève un budget sur le pair qui demande, compté par adresse IPv4 ou par /64 IPv6 : [400 jetons d’un coup, puis 200 par seconde](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/limit.rs#L31-L32). Une fois ouvert, chaque jeton a sa propre limite : 6 d’affilée, un toutes les 10 secondes en moyenne, 60 par heure. Le relais suit au plus un million de jetons, en mémoire.

Le push qu’il envoie est [toujours le même](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-push/src/apns.rs#L19-L27) :

```json
{"aps":{"alert":{"loc-key":"NEW_MESSAGE"},"mutable-content":1,"sound":"default"}}
```

`loc-key` permet à iOS d’afficher « Nouveau message » dans la langue du téléphone ; `mutable-content` confie le push à l’extension. Priorité 10, et APNs le jette au bout d’une heure si l’iPhone reste hors ligne. L’en-tête `apns-collapse-id` est l’étiquette de 16 octets de la boîte : quand deux nœuds réveillent l’iPhone pour le même message, une seule notification s’affiche. Le relais renouvelle son jeton d’authentification APNs toutes les 50 minutes. Son code ne journalise ni jeton d’appareil, ni étiquette, ni raison APNs, seulement des compteurs agrégés.

Côté nœud, l’adresse du relais doit être publique : un nœud refuse les adresses privées et le port 0, si bien qu’un abonnement ne peut pas le pointer vers une machine de son propre réseau. Il envoie au plus 50 réveils par seconde à un même relais, réessaie une fois après 5 secondes, et met de côté pendant 5 minutes un relais qui ne répond pas.

## Qui voit quoi

| Qui | Voit | Ne voit pas |
|---|---|---|
| Un nœud responsable | une boîte, un jeton scellé opaque et l’adresse du relais | le jeton APNs, l’iPhone, l’expéditeur, le contenu |
| Le relais (`barking-push`) | qu’un nœud demande de réveiller un jeton ; le jeton APNs une fois ouvert | la boîte, l’expéditeur, le contenu |
| Apple (APNs) | qu’un iPhone reçoit un push Barking, et quand | la boîte, l’expéditeur, le contenu |
| L’expéditeur | rien du réveil | qu’un réveil a eu lieu |

Aucun ne voit l’expéditeur ni le contenu. Chacun voit une pièce ; les limites viennent des pièces mises ensemble. L’app iOS montre le même tableau dans Réglages, sous Transparence, dans sa section Réveils.

<div class="status-list is-limit">

- **Un nœud et le relais coopèrent.** Le nœud connaît la boîte M, le relais sait quel jeton APNs il a ouvert pour cette requête. Ensemble, ils relient « la boîte M, c’est cet iPhone ».
- **Apple et un nœud coopèrent.** Ils rapprochent l’heure d’un dépôt de l’heure à laquelle un push a atteint un iPhone.
- **Le relais ou la clé APNs est compromis.** L’attaquant obtient les jetons APNs et l’heure des réveils, et peut envoyer des « Nouveau message » en trop. Il ne lit aucun message.

</div>

La parade est la même pour les trois : désactiver les **Notifications instantanées**. L’app annule ses abonnements à la synchro complète suivante, et l’iPhone revient à la relève à l’ouverture.

Les accusés prennent le même chemin. Un expéditeur peut s’abonner aux accusés de ses propres messages, pour savoir quand ils ont été livrés. Ce réveil-là est un push d’arrière-plan, sans alerte ni son (`content-available`, priorité 5). Le relais apprend alors une chose de plus : que ce réveil est un accusé, pas un message.

## 25 secondes dans l’extension

À l’arrivée du push, iOS lance l’extension de notification. Elle fait une relève courte : les boîtes du jour et de la veille, chez le meilleur nœud responsable qu’elle connaît. Elle déchiffre et range les messages, envoie les accusés s’il reste du temps, et remplace « Nouveau message » par la notification que l’utilisateur a choisie.

<figure>
{% diagram "extension-budget" %}
<figcaption>Le budget de temps de l’extension, d’après <code>Budget.swift</code>. La mesure sur un iPhone 13 Pro a pris 259 ms en médiane : le trait fin tout au début.</figcaption>
</figure>

Le [budget du code](https://github.com/NaKoCorp/Barking/blob/v0.9.0/apple/BarkingKit/Budget.swift#L26-L30) est strict. L’extension attend au plus 2 secondes le verrou de la base, tout son travail se termine 17 secondes après son départ, attentes du verrou comprises, et la fermeture dispose d’une seconde de plus. Cela garde plusieurs secondes de marge sous les 25 qu’accorde iOS. Si l’app tient la base, si l’iPhone n’a pas été déverrouillé depuis son redémarrage, ou si iOS coupe le temps, le push s’affiche tel qu’il est arrivé : « Nouveau message ». Rien n’est perdu ; le message reste sur les nœuds.

La seule mesure publiée à ce jour, dans l’[issue #12](https://github.com/NaKoCorp/Barking/issues/12) : sur un iPhone 13 Pro, en 12 réveils, la mémoire a culminé à 3,3 Mo en médiane (3,7 Mo au plus) et l’ensemble a pris 259 ms en médiane (1,3 s au plus). Les 12 ont affiché le nom et le texte de l’expéditeur. Les conditions étaient faciles : un nœud sur le réseau local, un message par push. Par internet, la relève prendra plus longtemps.

Ce qu’affiche la notification est un réglage, **Aperçu** : nom et texte, nom seulement, ou « Nouveau message ». Avec le verrou de l’app, c’est toujours « Nouveau message ».

## Quand le push n’arrive pas

Le relais est en panne, la file de [10 000 réveils](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-node/src/wake/sender.rs#L35) du nœud est pleine, ou un nœud ne réveille tout simplement pas. Aucun message n’est perdu dans ces cas. Les messages attendent sur les nœuds, et l’app les relève à l’ouverture, ou quand iOS lance son rafraîchissement d’arrière-plan (`com.nakocorp.barking.refresh`, environ 30 secondes accordées, au moment choisi par iOS).

L’app montre où elle en est. Sous Transparence, la section Réveils indique son état, les nœuds abonnés, ce que voit chaque partie et le dernier réveil traité par l’extension.

## Limites connues

À la version v0.9.0 :

- **Le relais est une pièce centrale pour iOS.** NakoCorp est seul à l’opérer, à cause des règles d’Apple sur la clé APNs. Quand il tombe, les notifications sont en retard ; les messages ne sont pas perdus.
- **Sept jours de silence mettent fin aux abonnements.** Un iPhone qui reste plus de 7 jours sans ouvrir l’app, sans rafraîchissement d’arrière-plan et sans recevoir de message n’a plus d’abonnement. Il ne reçoit plus de push jusqu’à la prochaine ouverture de l’app.
- **La limite par jeton est approximative** quand plusieurs instances du relais tournent, puisque chacune compte de son côté.
- **Des vues qui divergent retardent le premier réveil.** La règle 3 + 3 > 5 suppose que l’expéditeur et le destinataire s’accordent sur les cinq nœuds responsables. Sinon, le réveil attend la recopie entre nœuds, ou le repli.
- **Aucun délai aléatoire avant un réveil.** Le rapprochement d’horaires entre un dépôt et un push est une limite connue, pas une chose que Barking masque aujourd’hui.
- **Pas de push sur Android.** Android relève lui-même en arrière-plan ; aucun réveil par push n’est prévu.

Le côté nœud est dans le code que vous pouvez lancer aujourd’hui. Pour aider, lancez un nœud qui accepte les réveils (`[wake] enabled = true`, la valeur par défaut) en suivant [Faire tourner un relais Barking](/fr/blog/faire-tourner-un-relais-barking/). Ou relisez le format du jeton scellé dans [`crates/barking-proto/src/push.rs`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/crates/barking-proto/src/push.rs) et signalez toute faiblesse par le canal privé de [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/SECURITY.md).

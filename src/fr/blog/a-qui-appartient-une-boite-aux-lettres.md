---
title: À qui appartient une boîte aux lettres ?
description: "Un tiers pouvait occuper les 4 places d’abonnement push d’une boîte d’introduction Barking. La correction de v0.2.0, son coût, ce qui reste ouvert."
date: 2026-12-13T10:00:00+01:00
translationKey: who-owns-a-mailbox
tags: [barking, security, postmortem, protocol]
barking: true
draft: false
cta: Vous avez trouvé une faiblesse ? Signalez-la en privé depuis l’onglet Security du dépôt, comme le décrit SECURITY.md. Si vous faites tourner un nœud, passez en v0.12.0 ou plus récent.
---
## Une place que n’importe qui pouvait prendre

Un nœud garde au plus quatre abonnements push par boîte aux lettres. La règle est là contre l’abus. Jusqu’à v0.2.0, elle permettait aussi à quiconque détenait votre carte de contact de prendre les quatre places de votre boîte d’introduction sur un nœud. Ensuite, votre propre iPhone demandait à s’abonner et recevait `MailboxFull`.

Voici le post-mortem de cette faiblesse : ce qui était faux, pourquoi la correction évidente ne marchait pas, ce que fait Barking aujourd’hui, et ce qui reste ouvert.

<figure>
{% diagram "timeline" %}
<figcaption>Du signalement à la correction en un jour, puis le coût en vie privée remboursé trois semaines plus tard.</figcaption>
</figure>

Les faits d’abord :

- **Signalée** le 2026-11-15, par une revue automatisée menée avec l’outil Daybreak d’OpenAI et le modèle GPT Sol 5.1. Ce n’était pas un audit. Barking n’a pas été audité.
- **Corrigée** par la [PR #59](https://github.com/NaKoCorp/Barking/pull/59), fusionnée le 2026-11-16, et publiée le même jour dans [v0.2.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.2.0).
- **Rendue publique** dans l’avis [GHSA-5f58-6hv4-6wh6](https://github.com/NaKoCorp/Barking/security/advisories/GHSA-5f58-6hv4-6wh6), publié le 2026-11-18, gravité moyenne, versions touchées : avant 0.2.0. Aucun CVE n’a été attribué.

L’impact réel était étroit. Personne ne pouvait lire un message, ni se faire passer pour vous. Ce que vous pouviez perdre, c’était le réveil push des **messages de premier contact**, sur les nœuds où vos places étaient prises, pendant [8 jours](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-node/src/wake/mod.rs#L24-L26) au plus, renouvelables. Les messages arrivaient quand même à l’ouverture de l’app ou au rafraîchissement d’arrière-plan d’iOS. Simplement en retard.

La correction est décrite telle qu’elle est sortie dans v0.2.0 (commit `379cbec`). Le reste de l’article, et chaque test cité, a été vérifié sur [v0.13.1](https://github.com/NaKoCorp/Barking/releases/tag/v0.13.1) (commit `cddc5e7`).

## Les boîtes d’introduction, et pourquoi elles sont publiques

Quand un inconnu vous écrit pour la première fois, il n’y a encore aucune session entre vous. Le message va dans la **boîte d’introduction** de votre appareil, qui change chaque jour, comme l’explique [Cacher qui parle à qui](/fr/blog/cacher-qui-parle-a-qui/). L’expéditeur la calcule depuis votre carte de contact et la date. Il le faut : c’est ainsi qu’un premier message vous trouve sans annuaire.

Pour réveiller un iPhone, l’app s’abonne auprès de trois des nœuds qui gardent chacune de ses boîtes, comme le décrit [Des notifications push sans dire à Apple à qui vous parlez](/fr/blog/push-sans-apple/). Un nœud garde l’abonnement et demande au relais push de réveiller l’appareil quand un message arrive. Pour que ça reste peu coûteux, un nœud accepte au plus [4 abonnements](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-node/src/wake/mod.rs#L24) par boîte et par sorte, chacun avec une preuve de travail.

Les boîtes de session sont un autre cas. Seuls les deux contacts les connaissent. Un contact qui en remplirait une ne bloquerait que les notifications de ses propres messages, ce qu’il obtient déjà en n’écrivant pas. La boîte d’introduction est la boîte exposée : quiconque a la carte peut la calculer, et la carte est faite pour circuler.

## La faiblesse

Avec une carte de contact en main, un tiers pouvait calculer votre boîte d’introduction pour un jour donné, puis envoyer à un nœud quatre abonnements pour elle, chacun avec une preuve de travail valide. Le nœud les acceptait : la boîte avait des places libres. Quand votre iPhone venait s’abonner, le nœud répondait `MailboxFull`.

Rien dans le protocole ne disait qui avait le droit d’occuper une place. Le rapport l’a classée comme un contrôle d’autorisation manquant (CWE-862). La conception du push avait jusque-là accepté le risque, comme limite connue : remplir des places coûte des preuves de travail, et les messages arrivent quand même par la relève. Le rapport avait raison : une limite connue reste une faiblesse quand le propriétaire n’a aucun moyen de récupérer sa place.

## Pourquoi une signature seule ne suffisait pas

La première idée est de laisser le propriétaire signer l’abonnement. Le nœud vérifie la signature, et une demande signée l’emporte sur les autres.

Ça ne marche pas avec le calcul qu’utilisait Barking. Dans [v0.1.0](https://github.com/NaKoCorp/Barking/blob/v0.1.0/crates/barking-core/src/mailbox.rs#L35-L41), la boîte d’introduction se calculait depuis la seule clé d’échange `dh` de l’appareil, une clé X25519 qui ne sait pas signer. La clé de signature de la preuve n’avait donc rien à voir avec la boîte. Un tiers pouvait prendre votre `dh` sur la carte, y ajouter **sa propre** clé Ed25519, signer avec, et présenter une preuve que le nœud acceptait : la bonne boîte, une signature valide.

Trois approches ont été pesées :

1. **Lier la clé de signature au calcul de la boîte.** La boîte se calcule depuis les deux clés : seul le détenteur de la clé de signature peut la prouver. Retenue.
2. **Signer avec la clé `dh`**, par XEdDSA. Écartée : une primitive délicate de plus à auditer, pour un problème que la première approche règle.
3. **Expulser l’abonnement le plus ancien quand la boîte est pleine**, sans preuve. Écartée : un tiers pourrait alors pousser le propriétaire dehors, pire qu’avant.

## La correction : lier la clé, prouver après un refus

<figure>
{% diagram "before-after" %}
<figcaption>Avant v0.2.0, rien ne reliait une place à son propriétaire. Depuis v0.2.0, le propriétaire prouve que la boîte est la sienne et reprend la place non prouvée la plus ancienne.</figcaption>
</figure>

**Un nouveau calcul.** Depuis v0.2.0, la boîte d’introduction vaut [`BLAKE3 derive_key("barking/v1/intro-mailbox", sig ‖ dh ‖ jour)`](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-packet/src/lib.rs#L87-L113), coupé à 16 octets, où `sig` est la clé Ed25519 de l’appareil. Il vit à un seul endroit, la crate `barking-packet` : le client et le nœud le calculent avec le même code.

**Une nouvelle requête.** `SubscribeOwned { sub, pow, owner }` porte un [`OwnerProof`](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/push.rs#L198-L210) avec `sig`, `dh`, `day` et une signature Ed25519. Le message signé se dérive du hash de l’abonnement entier et du jour, sous son propre contexte, `barking/v1/subscribe-owner`. La signature couvre donc la boîte, le relais, le jeton scellé, le hash d’annulation, l’expiration et la sorte. La clé de l’appareil ne signe jamais d’octets choisis par l’appelant : le cœur dérive lui-même le message.

**Les contrôles du nœud**, [dans cet ordre](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/src/wake/mod.rs#L75-L117) : une preuve n’est acceptée que sur un abonnement aux messages ; son jour doit tomber entre hier et aujourd’hui plus la fenêtre d’expiration ; le nœud recalcule la boîte depuis les clés et le jour de la preuve ; puis il vérifie la signature avec `verify_strict`. Tout échec donne `Malformed`.

**La règle des places.** Une ligne prouvée est marquée `owned` dans la base du nœud (schéma 5, migré depuis le 4). Ensuite :

<table>
<caption>Ce que fait un nœud d’un abonnement à une boîte d’introduction</caption>
<thead>
<tr><th scope="col">Requête</th><th scope="col">Boîte non pleine</th><th scope="col">Boîte pleine</th></tr>
</thead>
<tbody>
<tr><th scope="row">Non prouvée</th><td>Prend une place libre (<code>NodeFull</code> si le nœud est à son plafond global)</td><td>Refusée avec <code>MailboxFull</code>. Ne remplace jamais une ligne prouvée</td></tr>
<tr><th scope="row">Prouvée</th><td>Prend une place libre (<code>NodeFull</code> si le nœud est à son plafond global)</td><td>Prend la place de la ligne non prouvée la plus ancienne, sinon de la prouvée la plus ancienne. Pas de contrôle <code>NodeFull</code> : le total ne grandit pas</td></tr>
</tbody>
</table>

Toute la règle tient en [un `ORDER BY owned, rowid`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/src/wake/mod.rs#L182-L192) : les lignes non prouvées d’abord, les plus anciennes en tête.

**Quand le client prouve.** Pas par défaut. Le client [n’envoie une preuve qu’après `MailboxFull`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-net/src/sync.rs#L1988-L2004) sur sa propre boîte d’introduction, une fois par nœud et par synchro, et seulement à un nœud qui comprend la requête. Une boîte en bonne santé ne montre jamais de preuve à personne.

## Le déploiement : protocole 3 et coupure nette

Une nouvelle requête et un nouveau calcul, c’est un changement de protocole. v0.2.0 a passé [`PROTOCOL_VERSION` à 3](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/lib.rs#L21) et gardé [`MIN_PROTOCOL_VERSION` à 2](https://github.com/NaKoCorp/Barking/blob/v0.2.0/crates/barking-proto/src/client.rs#L55). Les nœuds et le relais push servaient encore les pairs en version 2, parce que les nœuds réutilisent la pile du client pour se parler. Sans ça, le DHT se serait coupé en deux pendant la mise à jour.

Les clients ont eu une coupure nette. Un client v0.1.0 et un client à jour calculaient des boîtes d’introduction différentes pour la même carte : ils ne pouvaient plus se joindre pour un **premier** contact. Les sessions déjà établies n’ont pas changé : elles utilisent des boîtes de session.

Pour les opérateurs de nœuds, l’action était simple : passer en v0.2.0 ou plus récent. Aujourd’hui la question ne se pose plus, puisque chaque release depuis v0.12.0 refuse les pairs plus anciens que son propre protocole.

## Ce que ça a coûté, et comment v0.12.0 l’a remboursé

La preuve de v0.2.0 avait un prix, écrit dans la PR comme limite connue. Un nœud qui la recevait apprenait la paire `(sig, dh)` de l’appareil. Avec ces deux clés, il pouvait calculer la boîte d’introduction de l’appareil pour **chaque** jour, et relier un jour au suivant. Le client limitait la fuite en ne prouvant qu’après un refus, et seulement au nœud qui avait refusé. Mais c’est le nœud qui choisit quand refuser.

<figure>
{% diagram "what-the-node-sees" %}
<figcaption>La même preuve, deux versions. Dans v0.2.0, elle portait les clés long terme de l’appareil. Depuis v0.12.0, elle ne porte que la clé aveuglée pour ce jour-là.</figcaption>
</figure>

v0.12.0 a supprimé ce prix, avec le durcissement post-quantique ([PR #121](https://github.com/NaKoCorp/Barking/pull/121)). La boîte d’introduction vient désormais de la clé de signature de l’appareil **aveuglée pour chaque jour**, comme le fait Tor v3 pour les adresses de services onion :

- le facteur d’aveuglement vaut `h_d = SHA-512("barking/v2/intro-blind" ‖ A ‖ jour)`, réduit modulo l’ordre du groupe, et la clé du jour vaut `A_d = h_d · A`, où `A` est la clé Ed25519 de l’appareil ;
- la boîte vaut [`BLAKE3 derive_key("barking/v2/intro-mailbox", A_d ‖ jour)`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/lib.rs#L95-L145), coupé à 16 octets. `dh` n’entre plus dans le calcul ;
- la preuve est [`OwnerProof { day, blinded, sig }`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/push.rs#L301-L312), signée avec le secret aveuglé `a_d = h_d · a`.

Le nœud vérifie la signature sous `A_d`, et que la boîte correspond à `A_d` et au jour. Il ne voit jamais `A` ni `dh` : il ne peut pas calculer la boîte d’un autre jour. Une signature faite avec la clé long terme est refusée (`verify_owner_rejects_long_term_signature`). Les expéditeurs calculent `A_d` depuis la carte : rien n’a changé pour eux.

Une limite demeure, la même qu’avant la correction : un nœud qui détient déjà votre carte peut calculer toutes vos boîtes d’introduction, comme n’importe quel expéditeur.

## Ce qui reste ouvert

<div class="status-list is-limit">

- **`NodeFull` l’emporte sur une preuve.** Un nœud à son plafond global (`max_subscriptions`, [1 000 000 par défaut](https://github.com/NaKoCorp/Barking/blob/v0.13.1/docs/deploy/barking-node.toml#L95-L108)) refuse un nouvel abonnement même prouvé, quand sa boîte a encore des places libres. Seule une boîte pleine se reprend. Remplir un nœud entier est une attaque en volume, hors du périmètre de `SECURITY.md`.
- **Un nœud malhonnête peut rejouer des demandes prouvées.** Un nœud qui répond `MailboxFull` peut recueillir plusieurs demandes prouvées pour un même jour et les rejouer auprès d’un nœud honnête. En général, ça ne change rien : ce sont les abonnements du propriétaire lui-même. Si le jeton APNs ou le relais a changé entre-temps, les lignes rejouées sont périmées et peuvent déplacer les lignes à jour jusqu’à leur expiration.
- **Le second point du rapport n’est pas traité ici.** Un jeton scellé rejoué peut déclencher une alerte parasite. La PR #59 l’a laissé de côté : la correction propre demande le droit de filtrage des notifications d’Apple.

</div>

## Ce qui a changé dans notre façon de travailler

Seulement ce qui se vérifie dans le dépôt :

- **Un test de bout en bout sur QUIC**, [`third_party_cannot_lock_intro_mailbox`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/crates/barking-node/tests/wake.rs#L335) : un attaquant remplit la boîte, le propriétaire reprend une place, et le relais du propriétaire reçoit le réveil.
- **Des tests unitaires pour chaque bord** de la règle des places et de la preuve : l’ordre d’expulsion, une ligne prouvée qu’une non prouvée ne peut pas remplacer, la fenêtre de jours à ses deux bouts, des preuves liées au contenu de l’abonnement, les clés étrangères refusées.
- **Les limites sont écrites**, dans les commentaires de [`barking-node.toml`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/docs/deploy/barking-node.toml#L95-L108) et dans la section « Network and app hardening » de [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/SECURITY.md).
- **L’avis est public**, même pour un problème de gravité moyenne, dans un prototype sans réseau public.

Sur v0.13.1, sur un Apple M4, le test de bout en bout et les 17 tests unitaires autour des places et de la preuve passent :

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
cargo test -p barking-node --test wake third_party_cannot_lock_intro_mailbox
cargo test -p barking-node --lib owned_
cargo test -p barking-proto --lib verify_owner
```

</div>

```text
test third_party_cannot_lock_intro_mailbox ... ok
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 10 filtered out; finished in 1.17s

test result: ok. 11 passed; 0 failed; 0 ignored; 0 measured; 242 filtered out; finished in 0.03s

test result: ok. 6 passed; 0 failed; 0 ignored; 0 measured; 118 filtered out; finished in 0.00s
```

Une revue automatisée a trouvé celle-ci. Elle n’a pas remplacé l’audit dont Barking a toujours besoin ([issue #19](https://github.com/NaKoCorp/Barking/issues/19)), et il a fallu un humain pour choisir entre trois corrections et voir ce que coûtait celle retenue. Si vous voyez quelque chose qu’elle a manqué, le canal privé est dans [`SECURITY.md`](https://github.com/NaKoCorp/Barking/blob/v0.13.1/SECURITY.md).

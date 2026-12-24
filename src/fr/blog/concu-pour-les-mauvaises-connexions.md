---
title: Conçu pour les mauvaises connexions
description: "Relève qui reprend, pages qui rapetissent avec le lien, file d’envoi chiffrée et score local : comment le client Barking survit à une coupure."
date: 2026-12-10T10:00:00+01:00
updated: 2026-12-24
translationKey: bad-connections
tags: [barking, networking, reliability]
barking: true
draft: false
cta: Lancez une synchro, coupez le réseau en plein milieu (ou tuez le processus), relancez, et dites-nous sur GitHub si quelque chose a été perdu ou relu deux fois.
---
## Partir du principe que le lien va lâcher

Tout le monde a vu une messagerie tourner dans le vide dans un train entre deux tunnels, sur une cellule 2G saturée, ou derrière un Wi-Fi d’hôtel qui laisse passer une requête sur trois. La plupart des clients traitent ça comme un cas limite : ils relancent toute la requête et espèrent.

Le client Barking en fait le cas normal. Il enregistre sa progression après chaque réponse, règle la taille de ses pages sur le débit qu’il mesure, garde chaque message sortant dans une file chiffrée jusqu’au retour de son accusé, et ne baisse le score d’un nœud que si ce nœud est pris en faute. Une connexion coupée en pleine synchronisation ne fait rien perdre, et la synchro suivante repart là où la précédente s’est arrêtée.

Aujourd’hui, le seul transport réseau livré par Barking est internet, par des relais qui parlent QUIC. Les liens Bluetooth LE, Wi-Fi et LoRa sont prévus, pas livrés. Tout ce qui suit vit dans le client, dans le crate `barking-net` et dans le cœur Rust, et sert aussi bien la ligne de commande que l’app iOS.

Chaque chiffre de cet article est une constante nommée du code. Tout a été vérifié sur Barking [v0.12.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.12.0) (commit `bfa927a`), et chaque lien pointe vers ce tag.

## Les messages attendent sur l’appareil : la file persistante

Quand vous envoyez un message, le cœur scelle le paquet et [l’écrit dans la table `outbox`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-core/src/core/send.rs#L469-L476) de la base de l’appareil, dans la même transaction que le message. Cette base est chiffrée par SQLCipher. Rien ne part encore sur le réseau : le client réseau lit la file à la synchro suivante.

Le paquet reste dans la file jusqu’au retour de son accusé, ou jusqu’à son expiration : [7 jours](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/lib.rs#L28) par défaut, avec un jour de grâce pour un paquet déjà sur le réseau. Un crash, un redémarrage ou un téléphone qui s’éteint sur le quai ne vide pas la file. Le temps, si : un message qu’aucun relais n’a pu prendre pendant ces 7 jours expire, et il faut le renvoyer.

Une synchro dépose dans un [ordre fixe](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L145-L150) : les accusés d’abord, parce qu’ils sont petits et ne demandent pas de preuve de travail ; puis la première copie de chaque message qu’aucun nœud n’a encore accepté ; puis les renvois ; puis les copies supplémentaires. Sur une fenêtre courte, ce qui compte le plus part en premier.

Un nœud n’est pas sollicité de nouveau trop tôt. Les [délais](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L19-L27) sont :

- **24 heures** après qu’un nœud a accepté le paquet, ou l’a refusé pour de bon ;
- **10 minutes** après `NodeFull` ou `MailboxFull`, car la place peut revenir ;
- **1 heure** après un accusé arrivé avant son paquet.

## Déposer une fois, copier ensuite

<figure>
{% diagram "deposit-lifecycle" %}
<figcaption>Un message, de la file à son accusé. Avec la première copie, il ne dépend plus de votre seul appareil ; les autres le rendent plus difficile à perdre.</figcaption>
</figure>

Un message part d’abord chez **un** seul nœud : le mieux classé des nœuds responsables de sa boîte. Une fois que ce nœud l’a accepté, le message ne dépend plus de votre seul appareil, car les nœuds responsables recopient chaque boîte entre eux, comme l’explique [Une messagerie sans serveur central](/fr/blog/sans-serveur-central/).

Le client ajoute ensuite des copies chez d’autres nœuds responsables, [3 en tout](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L19) au plus, placées en dernier dans l’ordre des dépôts. Si la synchro manque de temps ou de budget de preuve de travail, elles attendent la suivante : les messages attendent, les accusés partent quand même.

Si aucun accusé n’est revenu [6 heures](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L21) après la première acceptation, le message est redéposé chez les nœuds responsables qui ne l’ont pas encore. Les accusés, et la façon dont ils effacent chaque copie, sont le sujet de [Livré une fois, effacé partout](/fr/blog/livre-une-fois-efface-partout/).

## Des relèves qui reprennent

Pour relever, le client regroupe ses boîtes par meilleur nœud responsable et les demande [64 à la fois](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-node/src/rules.rs#L44) au plus. Un nœud répond par pages, chacune avec un curseur qui marque où commence la suivante. Le nœud ne réutilise jamais un curseur.

Le client garde la position atteinte **pour chaque nœud et chaque boîte**. Les positions, avec le registre des dépôts et les scores des nœuds, forment l’état réseau, [enregistré après chaque réponse](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L1-L2) dans la même base chiffrée, sous la clé [`net`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L22). Rien n’est écrit en clair sur le disque.

Une connexion coupée coûte donc une page au plus. La synchro suivante demande à chaque nœud de repartir de la position enregistrée, pas du début de la boîte.

Trois règles gardent cette position juste :

- **Une page est prise entière ou pas du tout.** Une page coupée en route est jetée et redemandée, si bien qu’une position ne pointe jamais au milieu d’une page.
- **Une limite de débit n’est pas un échec.** Une réponse `RateLimited` après quelques pages donne une [relève partielle](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L1162-L1163) : les pages prises sont gardées, le reste attend.
- **Une relève n’est finie que si elle est complète.** Le jour de la dernière relève complète n’avance ([`mark_polled`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L65)) que si toutes les boîtes de conversation ont été relevées en entier. Sinon, le CLI le dit : « Poll not recorded: some mailboxes were not fetched in full ».

## Des pages qui rapetissent et grandissent

<figure>
{% diagram "adaptive-pages" %}
<figcaption>La taille de page qu’un client garde pour un nœud, synchro après synchro. Une coupure s’arrête à 64 Kio ; seul un délai dépassé à débit lent descend plus bas.</figcaption>
</figure>

Une page est demandée à [1 Mio, puis 256 Kio, 64 Kio et 16 Kio](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L68-L71) : quand une page est coupée ou trop lente, la même page est redemandée, d’une taille plus petite.

Chaque page a son propre délai : [20 secondes, plus le temps de la recevoir à 16 Kio/s](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L90-L104), 70 secondes au plus. Cela donne 21 s pour une page de 16 Kio et 70 s pour 1 Mio. Le nœud a une règle symétrique de son côté : il coupe une réponse que le client ne lit pas dans les [10 s, plus le temps à 32 Kio/s](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-node/src/server.rs#L774-L780), 60 s au plus. Le délai du client est exprès le plus long des deux : sur un lien trop lent pour la page, c’est le nœud qui coupe.

La taille atteinte avec chaque nœud est gardée d’une synchro à l’autre. Deux sortes d’échec sont traitées différemment :

- **Une coupure instantanée** (flux réinitialisé, octets tronqués ou illisibles) ne prouve rien sur le lien : un nœud peut en provoquer une gratuitement. Après une coupure, la taille gardée pour la synchro suivante [ne descend jamais sous 64 Kio](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L76-L80).
- **Un délai dépassé à un débit mesuré trop faible pour la page** est la seule chose qui fait passer la taille gardée sous ce plancher, jusqu’à 16 Kio.

À la fin de chaque synchro, la taille gardée [double](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L392-L401), jusqu’à 1 Mio, pour chaque nœud où aucun délai lent ne l’a confirmée. Pendant une synchro, des pages pleines qui arrivent vite la font monter d’un cran.

Dernière règle : une page n’est [jamais demandée plus grande que ce que le temps restant permet](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L34-L36). Le client demande une page qui tient deux fois dans ce qui reste de l’appel : un appel court sur un lien lent avance quand même. Chaque appel a ses propres bornes : [10 000 éléments, 64 Mio](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L64-L67), [1 000 pages et 2 minutes](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-proto/src/client.rs#L277-L280).

## Mauvais réseau ou mauvais nœud ?

Un client qui met chaque délai dépassé sur le dos du nœud finit par écarter de bons nœuds à chaque trajet en train. Un client qui n’accuse personne continue de déposer chez un nœud qui jette les messages. Barking tient un score de fiabilité pour chaque nœud, sur l’appareil seulement. Ce score [ne quitte jamais l’appareil](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L1-L5).

Chaque nœud part de 0,5. Ces événements le font bouger ([`score.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L12-L25)) :

| Événement | Effet |
|---|---|
| Un message que le nœud avait accepté a disparu, sans accusé ni expiration pour l’expliquer | −0,3 |
| Échec de connexion ou délai dépassé, **si un autre nœud a répondu** pendant la même synchro | −0,1 |
| Échec de connexion ou délai dépassé alors qu’aucun nœud n’a répondu | aucun |
| Un message que le nœud avait accepté est toujours là | +0,05 |
| Une requête a réussi | +0,02 |
| `RateLimited`, `NodeFull`, `MailboxFull` | aucun |

La règle en gras est la plus importante. Si aucun nœud ne répond, c’est la connexion du client qui est en cause, et [aucun score ne baisse](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/score.rs#L90-L104). Un nœud qui refuse parce qu’il est occupé ou plein se comporte correctement, et ne perd rien non plus.

Sous 0,2, un nœud est [mis à l’écart 7 jours](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/lib.rs#L39). Son score est gardé, puis remonte de 0,05 par jour vers 0,5.

Le contrôle des pertes ne coûte aucune requête de plus. Un expéditeur relève déjà les boîtes de ses messages en attente d’accusé : il voit si les nœuds qui les ont acceptés les ont encore. Deux contrôles attrapent un nœud qui répond sans rien garder : chaque boîte relevée en entier est relue chez un autre nœud responsable, et une boîte qui contient un message accepté est relue depuis son début, chacun [au plus toutes les 6 heures](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L246-L253) par nœud et par boîte. Un message perdu est [redéposé aussitôt](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/plan.rs#L255), chez un autre nœud.

Le score n’est pas un bouclier. Un nœud fautif n’est repéré qu’après une perte constatée. Ce qui limite le dommage, ce sont le nombre de copies, les copies que les nœuds font entre eux, et les renvois.

## Quand le réseau a tout simplement disparu

Parfois, le problème n’est pas un nœud : il n’y a plus de réseau du tout. Le client distingue les deux cas. Si aucun nœud n’a encore répondu pendant la synchro et que [3 connexions de suite](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L254-L256) échouent, il en tente une de plus : un nœud ajouté à la main ou intégré au client, pas encore essayé. Si celui-là échoue aussi, la synchro s’arrête, et le CLI [affiche](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-cli/src/main.rs#L664-L666) :

```text
network unreachable, nothing is lost
```

« Nothing is lost » (rien n’est perdu) ne vaut que pour cette synchro : aucun score ne baisse, le jour de relève n’avance pas, et la file n’est pas touchée. Les messages qu’elle contient expirent toujours au bout de leurs 7 jours. Les nœuds qui ont échoué passent en dernier pendant [24 heures](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/state.rs#L23-L25) : la synchro suivante essaie d’abord d’autres nœuds.

## Bien dépenser trois minutes

<figure>
{% diagram "sync-timeline" %}
<figcaption>L’ordre d’une synchro complète. Les plafonds sont ceux du code ; les largeurs ne sont pas à l’échelle.</figcaption>
</figure>

Une synchro complète dure [3 minutes au plus](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L209). Elle les dépense [dans cet ordre](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L1-L65) :

1. **Vue du réseau**, seulement quand moins de 3 nœuds sont joignables.
2. **Relève des conversations**, [90 secondes au plus](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L222) pour tous les nœuds responsables ensemble.
3. **Dépôts** : les accusés, puis les premières copies, puis le reste. Le budget de preuve de travail est de [2^28 essais](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L218-L220), environ 1 000 dépôts à 18 bits.
4. **Relève des introductions**, [45 secondes et 8 Mio au plus](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L223-L228), parce que quiconque a votre carte de contact peut remplir ces boîtes.
5. **Entretien**, avec le temps qui reste : nouveaux nœuds pour la vue, abonnements de réveil, rapports des nœuds.

Vos conversations passent avant les inconnus, et vos messages partent avant que le client ne range sa vue du réseau. Sur iOS, l’extension de notification fait une synchro rapide de [25 secondes et 2 Mio](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs#L210-L217), décrite dans [Des notifications push sans dire à Apple à qui vous parlez](/fr/blog/push-sans-apple/).

Ces règles ont des tests qui tournent contre de vrais nœuds locaux. [`slow_network_puts_first_copy_before_maintenance`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/tests/network.rs#L668) ralentit chaque réponse et vérifie que la relève des conversations et la première copie passent avant l’entretien. [`cut_mid_sync_resumes`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/tests/network.rs#L556) fait envoyer par Alice 70 messages de 3 Ko, plus qu’une page de 1 Mio, et arrête tous les nœuds pendant que Bob les relève. La synchro suivante de Bob repart des positions enregistrées et reçoit chaque message exactement une fois. Lancés en v0.12.0 sur un Apple M4 :

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
cargo test -p barking-net --test network -- cut_mid_sync_resumes \
  slow_network_puts_first_copy_before_maintenance slow_link_backlog_and_intro_progress
```

</div>

```text
running 3 tests
test cut_mid_sync_resumes has been running for over 60 seconds
test slow_link_backlog_and_intro_progress has been running for over 60 seconds
test slow_network_puts_first_copy_before_maintenance has been running for over 60 seconds
test cut_mid_sync_resumes ... ok
test slow_link_backlog_and_intro_progress ... ok
test slow_network_puts_first_copy_before_maintenance ... ok

test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 9 filtered out; finished in 172.79s
```

## Pas encore

<div class="status-list is-planned">

- **Transports mesh.** Bluetooth LE, Wi-Fi et LoRa, et l’ordonnanceur qui choisirait entre eux, sont sur la [feuille de route](https://github.com/NaKoCorp/Barking/blob/v0.12.0/README.md#L155). Le cœur sait déjà [découper un paquet en trames](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-packet/src/fragment.rs#L1-L5), chacune vérifiée par un hash BLAKE3, et les réassembler, mais aucun transport livré ne s’en sert.
- **Traversée de NAT.** Aucune côté nœud : un relais doit être joignable à une adresse publique.
- **Synchro automatique dans le CLI.** [La synchronisation est manuelle pour l’instant](https://github.com/NaKoCorp/Barking/blob/v0.12.0/README.md#L91) : vous lancez `barking sync`.

</div>

Barking est un prototype, et il n’a pas été audité. Pour essayer de casser la reprise, il vous faut deux profils CLI et un relais : [Faire tourner un relais Barking](/fr/blog/faire-tourner-un-relais-barking/) en installe un. Lancez une `barking sync`, coupez le réseau ou tuez le processus en plein milieu, relancez, et vérifiez que rien n’est perdu ni relu deux fois. L’ordre exact d’une synchro est dans [`sync.rs`](https://github.com/NaKoCorp/Barking/blob/v0.12.0/crates/barking-net/src/sync.rs). Tout écart avec cet article va dans une [issue](https://github.com/NaKoCorp/Barking/issues).

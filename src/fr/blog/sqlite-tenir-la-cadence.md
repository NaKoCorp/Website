---
title: Faire tenir la cadence à SQLite
description: "Un relais Barking plafonnait à un fsync par dépôt. Le commit groupé, avec un seul thread écrivain, a multiplié les écritures durables par 9,2."
date: 2026-12-23T10:00:00+01:00
translationKey: sqlite-keep-up
tags: [barking, rust, sqlite, performance]
barking: true
draft: false
cta: Lancez le banc sur votre propre disque et publiez le résultat dans une discussion GitHub, avec la machine et le système de fichiers. Puis lancez un relais.
---
## Un fsync par dépôt

Un relais Barking garde des paquets chiffrés jusqu’à ce que leur destinataire les relève, comme l’explique [Sans serveur central](/fr/blog/sans-serveur-central/). Chaque dépôt est une écriture dans un fichier SQLite, et chaque accusé en est une autre.

Jusqu’en novembre, chacune de ces écritures était sa propre transaction, sur une seule connexion derrière un `Mutex`. Mesuré sous Linux (ext4, un vrai `fsync`), avec un commit par dépôt, un relais encaissait environ **1 800 dépôts par seconde**. Le processeur n’y était pour rien : vérifier un dépôt coûte de l’ordre d’une microseconde (une estimation, pas un banc). Le relais passait son temps à attendre que le disque confirme chaque commit.

La correction n’a pas changé de base de données. Elle a changé le nombre de commits. Regrouper dans un seul commit les opérations qui attendent déjà a multiplié les écritures durables par **9,2** sous charge, sur le même disque Linux, sans rien céder sur la durabilité.

Cet article décrit le code tel qu’il est dans [v0.17.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.17.0) (commit `fee9890`), publiée le 2026-12-18.

## Ce que nous avons refusé de céder

La sortie facile était sur la table, et elle a été refusée :

- **`synchronous=NORMAL` reste exclu.** En mode WAL, `NORMAL` saute le `fsync` à chaque commit et ne synchronise qu’aux checkpoints. Un commit peut alors disparaître après une coupure de courant. Pour un relais, cela revient à répondre `Ok` pour un paquet qu’il perd ensuite, pendant que l’expéditeur croit une copie à l’abri. `synchronous=FULL` reste, et [un test](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L1319-L1325) le vérifie.
- **Un `Ok` n’est jamais envoyé avant le commit qui le contient.**
- **Pas de nouveau moteur.** RocksDB, LMDB ou Postgres n’enlèveraient pas le coût d’une écriture durable. Le plafond venait du nombre de commits, pas de SQLite.
- **Aucun changement de protocole ni de schéma,** et aucune nouvelle clé de configuration : la taille de file qui compte, `max_db_jobs`, existait déjà.

## Un écrivain, plusieurs opérations par commit

Un thread dédié, nommé [`barking-db-writer`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L48-L68), possède la connexion d’écriture. C’est un `std::thread`, pas une tâche `spawn_blocking` : il vit aussi longtemps que le nœud et ne partage jamais sa connexion. Les opérations lui arrivent par un canal `std::sync::mpsc`, chacune avec un canal à usage unique pour son résultat.

La boucle est courte. Sans ses journaux, [`writer_loop`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L124-L171) se lit ainsi :

```rust
while let Ok(first) = jobs.recv() {
    let mut done = Vec::new();
    let mut open = false;
    let mut taken = 0;
    let mut next = Some(first);
    while let Some(job) = next.take() {
        taken += 1;
        if !open {
            open = store.conn().execute_batch("BEGIN IMMEDIATE").is_ok();
        }
        if open {
            run_job(&mut store, &policy, job, &mut done);
            if store.conn().is_autocommit() {
                done.clear(); // SQLite rolled the whole transaction back
                open = false;
            }
        }
        if taken < max_batch {
            next = jobs.try_recv().ok();
        }
    }
    if open && store.conn().execute_batch("COMMIT").is_ok() {
        done.into_iter().for_each(|d| d()); // results, only now
    }
}
```

`recv()` bloque jusqu’à ce qu’il y ait du travail. Puis `BEGIN IMMEDIATE`, la première opération, et `try_recv()` pour chaque opération **déjà en attente**, jusqu’à [`MAX_BATCH`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L31-L32) = 256. Puis un seul `COMMIT`, un seul `fsync`, et les résultats repartent.

<figure>
{% diagram "before-after-commits" %}
<figcaption>Avant, chaque dépôt payait son propre fsync. Après, les dépôts qui arrivent pendant que le disque travaille se partagent le suivant.</figcaption>
</figure>

Il n’y a ni minuterie ni attente artificielle. À faible charge, un lot contient une seule opération et la latence ne change pas. Sous charge, les opérations arrivées pendant le `fsync` précédent forment le lot suivant. Le lot grossit exactement quand le disque est le goulot, et seulement alors.

`MAX_BATCH` est un plafond, pas la taille habituelle. Le serveur laisse au plus [`max_db_jobs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L5-L16) opérations en cours ou en attente, 64 par défaut, avec des parts plus petites par groupe d’adresses (`max_db_jobs / 16`) et par préfixe (`max_db_jobs / 8`). Au-delà, un client reçoit `RateLimited`. En pratique, c’est donc la file qui borne un lot, pas `MAX_BATCH`.

## Quand une opération échoue

Un lot mélange le travail d’inconnus. Une mauvaise opération ne doit pas entraîner les autres, alors chacune tourne dans son propre savepoint, dans [`run_job`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer.rs#L173-L192) :

<figure>
{% diagram "savepoints" %}
<figcaption>Quatre opérations dans une transaction. Seules une erreur de stockage ou une panique sont annulées, et seulement pour l’opération qui l’a causée.</figcaption>
</figure>

- `SAVEPOINT job`, puis l’opération, dans `catch_unwind`.
- **Succès :** `RELEASE job`. Le résultat attend le commit.
- **Erreur de stockage :** `ROLLBACK TO job; RELEASE job`. Rien n’en a été écrit, donc son erreur repart aussitôt.
- **Panique :** annulée de la même façon, puis abandonnée. L’appelant voit `Failed`.
- **Un refus n’est pas un échec.** Un dépôt refusé par une règle (quota dépassé, paquet expiré, preuve de travail invalide) est une réponse valable. Il garde son savepoint, et son refus part après le commit, comme tout résultat.

Deux cas font échouer tout le lot. Si SQLite annule de lui-même toute la transaction, après `SQLITE_FULL` ou une erreur d’entrée-sortie, la connexion revient en mode autocommit : `is_autocommit()` le voit, aucune opération déjà exécutée dans ce lot n’obtient de résultat, et l’écrivain ouvre une nouvelle transaction pour les suivantes. Si le `COMMIT` échoue, l’écrivain lance `ROLLBACK` et tout le lot répond `Failed`. Dans les deux cas, personne ne reçoit un `Ok` pour une écriture qui n’est pas sur le disque.

Un autre changement a rendu cela possible. Les règles qui ouvraient leur propre transaction (`rules::deposit`, `wake::subscribe`, la purge) ouvrent désormais des savepoints. Un savepoint fonctionne de la même façon seul, dans un test, et imbriqué dans le lot de l’écrivain.

## Des lecteurs qui n’attendent jamais l’écrivain

<figure>
{% diagram "writer-readers" %}
<figcaption>Les écritures font la queue pour l’unique thread écrivain. Les lectures pures vont à quatre connexions en lecture seule sur le même fichier.</figcaption>
</figure>

Le mode WAL laisse des lecteurs lire pendant qu’un écrivain écrit : une relève n’a donc aucune raison d’attendre derrière les dépôts. Le nœud ouvre [`READERS`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L107-L110) = 4 connexions de plus, avec `query_only=ON`, chacune derrière son `Mutex`, utilisées depuis `spawn_blocking`. [`with_reader`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L925-L957) leur confie les lectures pures des pairs : `Fetch`, `FindValue` et, ajoutées depuis, les lectures de slots et de morceaux de pièces jointes. Elles prennent quand même une place dans la même file bornée : les lectures ne peuvent pas non plus inonder le nœud.

Un lecteur ne voit que des données validées. Comme `Ok` n’est envoyé qu’après le commit, un client qui relève juste après son dépôt, ou après son accusé, en voit l’effet. Une base en mémoire, comme dans les tests unitaires, n’a pas de lecteurs : `with_reader` passe par l’écrivain.

## Purger sans tout bloquer

Les paquets expirent. Le nœud supprimait tous les expirés en une seule transaction, ce qui, après un pic, pouvait tenir la base plusieurs secondes pendant que les dépôts attendaient.

Désormais, [`purge_rows`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/server.rs#L1270-L1292) supprime au plus [`PURGE_BATCH`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L102-L104) = 2 000 lignes par table et par lot, au démarrage puis toutes les 60 secondes. Chaque lot est une opération parmi d’autres dans la file de l’écrivain : les dépôts s’intercalent entre deux lots.

## Les pragmas

Réglés à l’ouverture des connexions, dans [`store.rs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/store.rs#L292-L333) :

| Pragma | Écrivain | Chaque lecteur | Pourquoi |
|---|---|---|---|
| `journal_mode` | `WAL` | celui du fichier | Les lecteurs lisent pendant que l’écrivain écrit |
| `synchronous` | `FULL` | | Un dépôt confirmé survit à une coupure de courant |
| `secure_delete` | `ON` | | Les paquets supprimés sont écrasés ; un lot en partage désormais le coût |
| `cache_size` | 64 Mio | 16 Mio | La valeur par défaut de SQLite, 2 Mio, est petite pour une base de plusieurs Gio |
| `mmap_size` | 256 Mio | 256 Mio | Lit par le cache de pages du système, pas la mémoire du processus |
| `journal_size_limit` | 64 Mio | | Le fichier WAL reprend sa taille après un checkpoint |
| `busy_timeout` | 5 s | 5 s | Attend un verrou tenu par un autre processus, comme `status` |
| `query_only` | | `ON` | Un lecteur refuse toute écriture |

Au plus, les caches de pages ajoutent 64 + 4 × 16 = **128 Mio** au processus. La base du nœud est un SQLite simple (fonctionnalité `bundled` de rusqlite), pas du SQLCipher comme celle des clients : les paquets qu’elle garde sont déjà chiffrés de bout en bout.

## Les chiffres, et comment obtenir les vôtres

Le banc est [`bench_group_commit`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-node/src/writer/tests.rs#L312-L356) : 64 tâches concurrentes déposent 20 000 paquets de palier M par un écrivain sur un vrai fichier, une fois avec `max_batch` = 1 (l’ancien comportement, un commit par dépôt) et une fois avec 256. Il compte les dépôts par seconde et les commits.

| Machine et système de fichiers | `fsync` | Date, code | `max_batch` = 1 | `max_batch` = 256 | Commits | Rapport |
|---|---|---|---|---|---|---|
| Conteneur Linux (`barking-checks:alpine`), ext4 de la VM Docker | réel | 2026-11-03, premier commit groupé | 1 804/s | 16 594/s | 20 000 → 315 | **×9,2** |
| Conteneur Linux (VM OrbStack sur un Apple M4), btrfs | réel | 2026-12-23, v0.17.0 | 1 639/s | 14 319/s | 20 000 → 315 | ×8,7 |
| macOS sur un Apple M4, APFS | sans vidage du cache disque | 2026-11-03, premier commit groupé | 12 688/s | 36 654/s | 20 000 → 315 | ×2,9 |
| macOS sur un Apple M4, APFS | sans vidage du cache disque | 2026-12-23, v0.17.0 | 9 312/s | 28 883/s | 20 000 → 316 | ×3,1 |

L’objectif écrit avant le travail était ×10. La mesure Linux donne ×9,2 : proche, pas atteint. Relancé le 2026-12-23 sur v0.17.0, dans une autre VM Linux et sur un autre système de fichiers, il donne ×8,7. Même ordre, autre disque : ne comparez un rapport qu’avec ceux d’une même machine.

macOS gagne moins parce que son `fsync` ne demande pas au disque de vider son cache. Il faut pour cela `F_FULLFSYNC`, que SQLite n’utilise qu’avec `PRAGMA fullfsync`, et le nœud ne le règle pas. Un commit y coûte déjà peu : il y a moins à partager. Linux est l’endroit où un commit coûte un vrai vidage, et où le regroupement paie.

Vingt mille dépôts en environ 315 commits, cela fait environ 63 par lot : presque toutes les 64 tâches ont un dépôt en attente chaque fois qu’un commit se termine. C’est `max_db_jobs` qui joue, pas `MAX_BATCH`.

Pour le lancer sur votre disque, depuis un clone de [Barking](https://github.com/NaKoCorp/Barking) à v0.17.0. `BARKING_BENCH_DIR` place la base sur le disque que vous voulez mesurer :

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
BARKING_BENCH_DIR=/path/on/the/disk/to/test \
  cargo test --release -p barking-node bench_group_commit -- --ignored --nocapture
```

</div>

Le 2026-12-23, d’abord dans la VM Linux, puis sous macOS sur le même Apple M4 :

```text
max_batch   1: 20000 deposits in 12.20 s = 1639/s, 20000 commits
max_batch 256: 20000 deposits in 1.40 s = 14319/s, 315 commits
test writer::tests::bench_group_commit ... ok

max_batch   1: 20000 deposits in 2.15 s = 9312/s, 20000 commits
max_batch 256: 20000 deposits in 0.69 s = 28883/s, 316 commits
test writer::tests::bench_group_commit ... ok
```

## Ce que cela ne règle pas

<div class="status-list is-limit">

- **Un banc n’est pas un relais.** Ce sont des dépôts concurrents dans un seul fichier, sans réseau, sans relèves, sans réplication et sans quotas par préfixe. La charge réelle d’un relais n’a pas été mesurée de bout en bout.
- **Le disque donne toujours le rythme.** Le commit groupé partage chaque `fsync` ; il n’en rend aucun plus rapide. Un disque lent donne un relais lent, juste moins lent sous charge.
- **Sur macOS, la garantie contre les coupures est celle du système.** Sans `fullfsync`, un commit que `fsync` a confirmé peut encore dormir dans le cache du disque.
- **Le relais voit toujours qui se connecte.** Barking est un prototype, non audité de l’extérieur, et les relais peuvent observer l’adresse IP des clients, comme le dit le [README](https://github.com/NaKoCorp/Barking/blob/v0.17.0/README.md). Cet article parle de ce qu’un relais écrit sur son disque, pas de ce qu’il voit sur le réseau.
- **Le réseau public de relais est en bêta.** Ses premiers nœuds tournent, sur la [carte du réseau](/fr/reseau/).

</div>

Si votre disque donne d’autres chiffres, ils valent la peine d’être publiés : la machine, le système de fichiers et le fait que `fsync` atteigne ou non le disque comptent plus que le code. Ensuite, si vous avez une machine de libre, [faites tourner un relais Barking](/fr/blog/faire-tourner-un-relais-barking/) avec les fichiers de [`docs/deploy`](https://github.com/NaKoCorp/Barking/tree/v0.17.0/docs/deploy).

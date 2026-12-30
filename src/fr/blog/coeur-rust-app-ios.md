---
title: Un cœur Rust dans une app iOS
description: "Appels UniFFI bloquants, un runtime tokio et un verrou de fichier par appel, aucune panique à la frontière : le cœur Rust de Barking sur iOS."
date: 2026-12-30T10:00:00+01:00
translationKey: rust-core-ios
tags: [barking, rust, ios, swift, architecture]
barking: true
draft: false
cta: Lisez et critiquez crates/barking-ffi et scripts/build-xcframework.sh, dans une issue ou une pull request. Si vous développez pour iOS, lancez scripts/test-ios.sh build sur votre Mac et signalez ce qui casse.
---
## Un seul crate pour toute la surface

L’app iPhone de Barking ne réécrit pas la messagerie en Swift. L’identité, les sessions, la base chiffrée et la synchronisation avec les relais sont en Rust, le même code que celui du client en ligne de commande. Swift dessine les écrans et demande les choses au cœur.

L’app appelle un seul crate Rust, [`barking-ffi`](https://github.com/NaKoCorp/Barking/tree/v0.17.0/crates/barking-ffi), et ses règles tiennent en trois lignes :

- Chaque fonction exportée est **bloquante**. Swift l’appelle hors du fil principal, une à la fois.
- Chaque appel prend le verrou de fichier de la base, ouvre le cœur, travaille, le ferme et rend le verrou. Rien ne reste ouvert entre deux appels.
- Aucune panique ne passe en Swift.

Ce modèle est simple exprès, et il tient dans une Notification Service Extension : mesurée sur un iPhone 13 Pro, l’extension culmine à **3,3 Mo** de mémoire, en médiane sur 12 réveils.

Cet article décrit le code tel qu’il est dans [v0.17.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.17.0) (commit `fee9890`). L’app iOS n’est pas encore publiée : ni sur l’App Store ni sur un TestFlight public ([#64](https://github.com/NaKoCorp/Barking/issues/64)). Une app Android est prévue sur le même crate ([#13](https://github.com/NaKoCorp/Barking/issues/13)) ; elle n’existe pas encore.

<figure>
{% diagram "layers" %}
<figcaption>L’app et son extension de notification atteignent toutes deux le cœur par barking-ffi, le seul crate qui leur est exposé. La base et son fichier de verrou sont dans l’App Group qu’elles partagent.</figcaption>
</figure>

Le cœur lui-même, `barking-core`, n’a aucun code réseau ; `barking-net` contient les connexions et la synchronisation. Aucun des deux ne dépend d’UniFFI. Seul `barking-ffi` en dépend, avec `crate-type = ["staticlib", "lib"]` et [UniFFI](https://mozilla.github.io/uniffi-rs/) 0.33.0. Côté Swift, seul `BarkingKit`, le framework que partagent l’app et ses extensions, appelle les liaisons Swift générées.

## Bloquant, exprès

UniFFI sait exporter des fonctions `async` et les traduire en `async` Swift. Barking ne s’en sert pas : aucune fonction exportée n’est `async`. Un appel qui touche au réseau construit son propre runtime tokio, à un seul fil, et le ferme avant de rendre la main. Voici [`block_on`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/net.rs#L372-L380), en entier :

```rust
pub(crate) fn block_on<F: Future>(f: F) -> Result<F::Output, BarkingError> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(BarkingError::internal)?;
    let out = rt.block_on(f);
    rt.shutdown_timeout(SHUTDOWN);
    Ok(out)
}
```

[`SHUTDOWN`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/net.rs#L244) vaut une seconde. Construire un runtime par appel coûte peu à côté d’un aller-retour réseau, et en échange :

- **Un fil, une mémoire prévisible.** Un runtime `current_thread` tourne sur le fil appelant et ne lance aucun groupe de fils. C’est surtout utile dans l’extension, où la mémoire est comptée.
- **Rien ne survit à une suspension.** iOS gèle une app en arrière-plan sans prévenir. Un runtime qui dure garderait sockets, minuteries et tâches pendant ce gel ; un runtime qui meurt avec son appel ne garde rien.
- **Aucun exécuteur ne passe la frontière.** Swift voit une fonction qui rend une valeur ou lève une erreur. Swift Concurrency d’un côté et tokio de l’autre n’ont jamais à s’entendre.

## Un appel à la fois, un verrou par appel

L’app et son extension de notification sont deux processus. Elles partagent une base SQLCipher dans le conteneur de l’App Group, et une seule à la fois peut l’avoir ouverte.

Le verrou est un fichier, `barking.lock`, à côté de la base. [`DbLock::acquire`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lock.rs#L40-L68) y prend un `flock` exclusif et non bloquant, réessaie toutes les 20 ms jusqu’à son délai, puis rend `Locked`. Chaque appel passe par [`with_core`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/device.rs#L432-L440) : prendre le verrou, ouvrir le cœur, travailler, fermer le cœur, rendre le verrou, dans cet ordre.

<figure>
{% diagram "call-lifecycle" %}
<figcaption>Un appel de synchronisation, de l’extérieur vers l’intérieur. Chaque intervalle s’ouvre dans celui du dessus et se ferme avant lui : le verrou n’est rendu qu’une fois le cœur et son runtime partis.</figcaption>
</figure>

Ouvrir le cœur à chaque appel semble coûteux, et ce le serait avec une phrase de passe : SQLCipher dériverait la clé avec PBKDF2 à chaque fois. Barking garde dans le trousseau une clé aléatoire de 32 octets et la donne brute à SQLCipher (`PRAGMA key = "x'…'"`) : l’ouverture saute la dérivation.

Pourquoi ne pas garder la base ouverte ? À cause de `0xdead10cc`. iOS tue une app suspendue qui tient un verrou de fichier dans un conteneur partagé. Le verrou doit avoir disparu avant la suspension, et le plus sûr est qu’aucun appel ne survive à son propre travail.

Les délais viennent de [`Budget.swift`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/BarkingKit/Budget.swift) :

| Budget | Valeur | Pourquoi |
|---|---|---|
| Attente du verrou dans l’app | 10 s | Un envoi pendant une synchronisation l’attend au lieu d’échouer |
| Synchronisation dans l’app | 8 s | Elle tient le verrou : synchronisation plus 1 s d’arrêt restent sous 10 s |
| Attente du verrou dans l’extension | 2 s | Au-delà, le push s’affiche tel quel : « New message » |
| Travail de l’extension, depuis son départ | 17 s | 5 s de marge sur les 25 s qu’accorde iOS |

Un raffinement depuis la première version : une synchronisation ouvre son verrou aux lectures de son propre processus. Un écran qui s’ouvre pendant une synchronisation [rejoint son verrou](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lock.rs#L80-L91) et lit par une connexion en lecture seule au lieu d’attendre. Les écritures, et l’autre processus, attendent toujours. Cela reste un seul `flock`.

## Côté Swift

[`CoreService`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/BarkingKit/CoreService.swift#L4-L7) est un `actor`, seul détenteur du `Device` FFI. Il envoie les appels un par un, ne lance jamais deux synchronisations ensemble, et publie chaque changement comme un `CoreChange` sur un `AsyncStream`. Les écrans écoutent ce flux et rechargent leurs modèles `@Observable` ; aucun ne touche au `Device`.

Chaque appel passe par [`DeviceCall.run`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/Barking/DeviceCall.swift#L4-L17) :

```swift
static func run<T: Sendable>(
    _ name: String,
    onExpire: (@Sendable () -> Void)? = nil,
    _ body: @escaping @Sendable () throws -> T
) async throws -> T {
    let task = await BackgroundTask(name: name, onExpire: onExpire)
    defer { Task { @MainActor in task.end() } }
    return try await Task.detached(priority: .userInitiated) { try body() }.value
}
```

La tâche d’arrière-plan (`beginBackgroundTask`) demande à iOS le temps de finir un appel lancé juste avant que l’utilisateur quitte l’app. `Task.detached` sort l’appel bloquant du fil principal et de l’exécuteur de l’acteur. L’extension de notification n’a pas d’`UIApplication` : elle travaille sur `DispatchQueue.global(qos: .userInitiated)`. Elle ouvre son identité avec `Device.at`, qui ne prend aucun verrou et ne lit rien, si bien que ses 2 secondes d’attente du verrou vont à la seule synchronisation.

Pour les tests, `CoreService` reçoit un `DeviceHandle` (le protocole auquel le vrai `Device` se conforme) et un `CallRunner`. Les tests unitaires lui donnent un faux appareil et leurs propres exécutants : `CoreService` est testé sans une ligne de Rust.

## Aucune panique ne passe la frontière

Une panique Rust qui se déroule jusque dans Swift est un comportement indéfini. Chaque appel exporté passe par [`guard`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lib.rs#L72-L78) :

```rust
pub(crate) fn guard<T>(
    f: impl FnOnce() -> Result<T, BarkingError> + UnwindSafe,
) -> Result<T, BarkingError> {
    catch_unwind(f).unwrap_or_else(|_| Err(BarkingError::internal("panic")))
}
```

La panique devient `Internal`, et son message est jeté : il pourrait contenir le nom d’un contact ou un bout de message. Un test, `panic_becomes_internal`, panique avec `"secret detail"` et vérifie que le mot n’est pas dans l’erreur.

Il y avait un piège. `catch_unwind` ne fait rien quand les paniques interrompent le processus, et le profil `release` de l’espace de travail a `panic = "abort"`, pour les builds reproductibles du CLI et du nœud. Le XCFramework a donc son propre profil, [`release-apple`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/Cargo.toml#L128-L138) :

```toml
[profile.release-apple]
inherits = "release"
panic = "unwind"
```

Les erreurs arrivent en Swift comme une `enum` typée : `Locked`, `NotFound`, `InvalidInput`, `Storage`, `Network`, `Internal`, puis des cas sur lesquels les écrans agissent (`NoSession`, `ContactBlocked`, `TooSoon { retry_at }` et d’autres ; [`error.rs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/error.rs)). Le détail technique va aux journaux, jamais à l’écran.

## Construire le XCFramework

[`scripts/build-xcframework.sh`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/scripts/build-xcframework.sh) fait 68 lignes. Dans l’ordre, il :

1. **Exige rustup,** et met en tête du `PATH` le cargo de la chaîne épinglée : les bibliothèques standard iOS viennent de rustup, même quand le Rust de Homebrew est installé.
2. **Exporte `IPHONEOS_DEPLOYMENT_TARGET=26.0`,** pour rustc et pour le C que compile le crate `cc` : SQLCipher et OpenSSL sont construits depuis les sources (`bundled-sqlcipher-vendored-openssl` de rusqlite).
3. **Construit `barking-ffi`** pour `aarch64-apple-ios` et `aarch64-apple-ios-sim`, avec le profil `dev` ou, avec `--release`, `release-apple`.
4. **Génère les liaisons Swift** avec `uniffi-bindgen generate --library`, un binaire de trois lignes derrière la feature `bindgen` du crate : le générateur a toujours la version d’UniFFI de la bibliothèque.
5. **Écrit un dossier d’en-têtes par tranche** avec un `module.modulemap`, puis lance `xcodebuild -create-xcframework`.
6. **Écrit le nom du profil** dans `target/apple/PROFILE`. Un script du projet Xcode le lit, et les configurations `Bench` et `Release` refusent une bibliothèque `dev` : personne ne mesure du Rust non optimisé par mégarde.

Le projet Xcode n’est pas versionné non plus : XcodeGen le génère depuis `apple/project.yml`. Pas de conflits de `.pbxproj`.

Pour le construire vous-même, depuis un clone de [Barking](https://github.com/NaKoCorp/Barking) à v0.17.0, sur un Mac avec Xcode, rustup et XcodeGen :

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
scripts/build-xcframework.sh            # dev, les deux tranches
scripts/build-xcframework.sh --release  # release-apple
scripts/test-ios.sh build
```

</div>

Le 2026-12-30, depuis un clone propre à `fee9890`, sur un Apple M4 (Xcode 27.3, Rust 1.100.1 comme l’épingle `rust-toolchain.toml`), réduit aux lignes qui terminent chaque étape (un `Finished` par tranche, chemins raccourcis) :

```text
$ scripts/build-xcframework.sh
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 1m 54s
    Finished `dev` profile [unoptimized + debuginfo] target(s) in 1m 02s
…/target/apple/BarkingFFI.xcframework
$ scripts/build-xcframework.sh --release
    Finished `release-apple` profile [optimized] target(s) in 1m 50s
    Finished `release-apple` profile [optimized] target(s) in 5m 30s
…/target/apple/BarkingFFI.xcframework
$ cat target/apple/PROFILE
release-apple
$ scripts/test-ios.sh build
==> xcodegen (0 s)
==> create Barking iPhone (com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro, com.apple.CoreSimulator.SimRuntime.iOS-27-2)
** TEST BUILD SUCCEEDED **
==> build (122 s)
```

Temps réels, caches froids : 3 min 58 s pour le XCFramework `dev`, 7 min 26 s pour `release-apple` (une seule unité de compilation et LTO complète, hérités de `release`), 2 min 36 s pour `test-ios.sh build`. Vos temps changeront avec la machine ; leur ordre ne devrait pas.

## Est-ce que ça tient dans une extension ?

C’est la question qui a décidé du design. Une Notification Service Extension dispose d’environ 24 Mo de mémoire, et de 25 secondes avant qu’iOS affiche le push tel quel. Barking s’est fixé un objectif de 20 Mo. Si le cœur Rust, avec SQLCipher et une connexion QUIC, n’avait pas tenu, l’extension aurait affiché « New message » et rien de plus.

La mesure date du 2026-11-05 ([#12](https://github.com/NaKoCorp/Barking/issues/12)) : un iPhone 13 Pro, un build `Bench` (Swift optimisé, Rust `release-apple`), un `barking-node` sur le réseau local, 12 réveils, l’app tuée avant chacun.

<figure>
{% diagram "extension-budget" %}
<figcaption>Pic de mémoire et temps total de l’extension, à l’échelle de leurs limites. iPhone 13 Pro, 12 réveils, 2026-11-05.</figcaption>
</figure>

- **Pic de mémoire** (`phys_footprint`) : 3,3 Mo en médiane, 3,7 Mo au plus. SQLCipher et une connexion QUIC ajoutent moins de 1 Mo à ce que le processus occupe avant tout travail.
- **Temps** du réveil à la notification prête : 259 ms en médiane, 1,3 s au plus. Presque tout part dans la récupération réseau.
- **La notification** a montré l’expéditeur et le texte 12 fois sur 12.

Ce sont des conditions faciles : un nœud sur le réseau local, un message par push. Par internet, ou avec plusieurs messages, la récupération prend plus longtemps ; rien dans la mémoire ne grandit avec le réseau. Un seul modèle a été mesuré : ni l’iPhone 12 ni les appareils à moins de mémoire. Pour ce que porte le push et qui apprend quoi, lisez [Des notifications push sans dire à Apple à qui vous parlez](/fr/blog/push-sans-apple/).

## Tester des deux côtés de la frontière

Trois niveaux, chacun son rôle :

- **Rust :** `crates/barking-ffi/tests`, 19 fichiers. Ils créent et rouvrent des identités, vérifient les erreurs typées, envoient entre deux `Device`, tiennent le verrou d’un côté et vérifient que l’autre attend puis reçoit `Locked`, et synchronisent contre un vrai `barking-node` lancé par le harnais de test.
- **Le pont :** `BridgeTests`, en XCTest sur simulateur. Il crée une identité par les liaisons Swift générées, la rouvre avec `Device.open(config:)`, et vérifie qu’une mauvaise carte de contact lève `BarkingError.InvalidInput`.
- **L’app :** `scripts/test-ios.sh build|unit|ui|tour|all`. `build` régénère le projet et le XCFramework seulement s’ils sont périmés, puis compile une fois pour les tests ; les autres commandes lancent leurs plans de test sans recompiler.

La CI lance le job `apple` sur `macos-26` quand un changement touche `apple/`, les crates ou le script de build : la tranche simulateur (`--sim-only`), puis `build`, `unit`, `ui` et `tour en`. Le simulateur n’impose pas la limite mémoire de l’extension : il vérifie que tout marche, pas que tout tient.

## Ce qui reste brut

- **Les liaisons générées** précèdent les contrôles stricts de concurrence de Swift : `BarkingKit` compile avec `SWIFT_STRICT_CONCURRENCY: minimal`.
- **La tranche simulateur est arm64 seulement.** Il n’y en a pas pour le simulateur sur un Mac Intel.
- **L’identifiant d’équipe et le groupe de trousseau** changeront au passage de l’app sur un compte Apple d’organisation.
- **Un seul appareil mesuré.** Les chiffres de l’extension viennent d’un iPhone 13 Pro ; les modèles plus anciens restent à vérifier pendant la bêta TestFlight.
- **Barking est un prototype,** sans audit externe, et les relais voient l’adresse IP des clients, comme le dit le [README](https://github.com/NaKoCorp/Barking/blob/v0.17.0/README.md).

La clé dans le Secure Enclave, le verrou de l’app et l’effacement feront l’objet d’un autre article ; la cryptographie des sessions est dans [Post-quantique dès le premier jour](/fr/blog/post-quantique-des-le-premier-jour/).

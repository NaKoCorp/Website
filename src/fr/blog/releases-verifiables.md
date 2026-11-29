---
title: Des releases vérifiables, sans clé de signature
description: "Aucune clé de mainteneur ne signe une release Barking : deux builds identiques, des attestations GitHub et une reconstruction à votre portée."
date: 2026-11-29
translationKey: verifiable-releases
tags: [barking, security, devsecops, supply-chain]
barking: true
draft: false
cta: Reconstruisez la dernière release, puis publiez ce que vous avez obtenu.
---
## Aucune clé de mainteneur ne signe une release Barking

Aucune clé de mainteneur ne signe une release Barking. Une release n’est publiée que si deux builds de chaque cible sortent identiques, octet par octet. GitHub atteste ensuite d’où vient chaque binaire, et vous pouvez reconstruire les mêmes octets sur votre propre machine : c’est le seul contrôle qui ne dépend pas de GitHub.

Une release contient trois programmes, `barking-cli`, `barking-node` (le relais) et `barking-push` (le relais de notifications iOS), pour trois cibles : `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl` et `aarch64-apple-darwin`. Soit neuf binaires, plus un fichier `SHA256SUMS`. Le [`README.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/README.md) et [`docs/VERIFYING.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/docs/VERIFYING.md) du projet le disent sans détour : GitHub est la seule racine de confiance des deux premières étapes de vérification, et la reconstruction est le contre-contrôle.

Cet article suit Barking [v0.9.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.9.0) (commit `c41eddf`), publiée le 28 novembre 2026. Chaque commande ci-dessous a été lancée sur cette version.

## D’un titre de pull request à une release publiée

Personne ne construit une release sur son ordinateur portable. Chaque étape, du titre d’une pull request aux images de conteneur, tourne dans GitHub Actions.

<figure>
{% diagram "release-pipeline" %}
<figcaption>D’une pull request fusionnée aux binaires et aux images publiés. Une seule différence entre les deux builds arrête la release.</figcaption>
</figure>

1. **Le titre fait le changelog.** Les pull requests sont fusionnées par squash : leur titre devient le message du commit. Un contrôle obligatoire, `PR title`, refuse tout titre qui ne suit pas [Conventional Commits](https://www.conventionalcommits.org/) : `fix` augmente la version de correctif, `feat` la version mineure.
2. **Une pull request de release suit `main`.** À chaque push, release-please ouvre ou met à jour une pull request intitulée `chore(main): release X.Y.Z`. Elle porte la version unique de `[workspace.package]` dans `Cargo.toml`, le `Cargo.lock` correspondant et la nouvelle section de `CHANGELOG.md`.
3. **La fusionner crée le tag.** release-please crée alors le tag `vX.Y.Z` et une release en brouillon. Il le fait avec une GitHub App dédiée, et non avec `GITHUB_TOKEN` : un tag créé avec `GITHUB_TOKEN` ne lance aucun workflow, et la release ne partirait jamais.
4. **Le tag lance `release.yml`.** Un ruleset `release tags` limite qui peut créer des tags `v*` et interdit de les déplacer ou de les supprimer.
5. **Vérifier, construire deux fois, comparer, attester, publier.** Le workflow vérifie que le tag est sur `main` et correspond à la version du workspace, construit chaque cible deux fois, compare les copies, atteste chaque binaire, attache les neuf fichiers et `SHA256SUMS` au brouillon, et seulement alors le publie. Une release n’est jamais visible sans ses fichiers.
6. **Les images en dernier.** Une fois la release publiée, les mêmes fichiers entrent dans deux images de conteneur sur ghcr.io, attestées elles aussi.

Pour la v0.9.0, la vérification du tag a commencé à 13:11:45 UTC et la release a été publiée à 13:22:17. Les images ont suivi une minute plus tard. L’essentiel de ces dix minutes, c’est le double build.

Chaque action tierce des workflows est épinglée par SHA de commit, et les permissions qui permettent de signer (`id-token: write`, `attestations: write`) n’existent que dans les jobs de publication et d’images. Seuls les jobs d’images ont `packages: write`.

## Deux builds qui doivent concorder

Chaque cible est construite deux fois, en copie `a` et copie `b`, sur deux runners neufs. Puis [`scripts/compare-copies.sh`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/scripts/compare-copies.sh) les compare octet par octet. Toute différence arrête la release, et la procédure de [`docs/RELEASING.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/docs/RELEASING.md) est claire sur la suite : ne pas la contourner.

<figure>
{% diagram "two-copies" %}
<figcaption>Deux copies par cible, sur des runners neufs du même fournisseur. Elles doivent être identiques avant toute publication.</figcaption>
</figure>

[`scripts/repro-build.sh`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/scripts/repro-build.sh) fige tout ce qui dérive d’habitude :

- **La chaîne Linux est une image épinglée par digest.** `docker/repro.Dockerfile` part de `rust:1.99.1-alpine3.24@sha256:44819b27…`, et chaque paquet APK installé par-dessus a sa version exacte dans `docker/apk/build.txt`. Une version manquante fait échouer le build.
- **L’heure est celle du commit.** `SOURCE_DATE_EPOCH` est l’horodatage du commit construit (`git log -1 --format=%ct`) : la date du build n’entre jamais dans le binaire.
- **Les chemins sont réécrits.** `--remap-path-prefix` remplace le dossier de build et le répertoire Cargo par des chemins fixes : un binaire ne garde pas trace de l’endroit où il a été construit.
- **Les binaires Linux sont statiques (musl).** Rien ne dépend de la bibliothèque C du système.
- **macOS est natif, avec un Xcode figé.** `.xcode-version` fixe le runner (`macos-26`), Xcode 26.6 et le SDK 26.5. Le workflow échoue si le SDK diffère.
- **Ni OpenSSL, ni SQLCipher.** Le script refuse de construire si l’arbre de dépendances du nœud ou du relais push contient l’un des deux. Le TLS passe par rustls.

Un détail à connaître : les deux familles de cibles n’utilisent pas le même compilateur. Les binaires Linux sortent du Rust 1.99.1 de l’image (`RUSTUP_TOOLCHAIN=1.99.1` neutralise `rust-toolchain.toml` dans le conteneur). Le binaire macOS est construit nativement avec le canal de `rust-toolchain.toml`, 1.100.0. Chacun est reproductible avec son propre compilateur.

Maintenant, la partie honnête. Les copies `a` et `b` tournent sur la même infrastructure, sous la même étiquette de runner (`ubuntu-26.04`, `ubuntu-26.04-arm` ou `macos-26`). Le double build attrape le non-déterminisme : un horodatage, une graine aléatoire, un chemin qui s’est glissé. Il n’attrape pas un GitHub compromis, puisque les deux copies le seraient de la même façon.

## Ce que prouve une attestation, et ce qu’elle ne prouve pas

Après la comparaison, le job de publication appelle [`actions/attest-build-provenance`](https://github.com/actions/attest-build-provenance) sur chaque binaire. Le résultat est une attestation de provenance (provenance attestation) : une signature Sigstore émise pour ce run du workflow, par l’identité OIDC de GitHub. Personne ne détient la clé : elle existe pour le run et lui est liée.

`scripts/verify-release.sh` contrôle chacune des neuf attestations avec `gh attestation verify` et quatre contraintes :

```sh
gh attestation verify "$file" -R NaKoCorp/Barking \
  --signer-workflow NaKoCorp/Barking/.github/workflows/release.yml \
  --source-ref refs/tags/v0.9.0 \
  --source-digest "$commit_of_your_tag" \
  --deny-self-hosted-runners
```

- `--signer-workflow` : le binaire a été produit par `release.yml` et par aucun autre workflow.
- `--source-ref` : depuis le tag `v0.9.0`.
- `--source-digest` : depuis le commit sur lequel pointe le tag dans votre propre clone. Un tag déplacé après la release est rejeté.
- `--deny-self-hosted-runners` : sur un runner hébergé par GitHub, pas sur une machine que quelqu’un aurait branchée.

C’est précis, mais c’est toujours GitHub qui l’affirme. `docs/VERIFYING.md` liste ce que l’attestation ne couvre pas : une compromission de GitHub, de ses runners ou du workflow de release. Et quiconque prend le contrôle d’un compte de mainteneur peut publier une release qui passe à la fois l’étape des sommes de contrôle et celle des attestations.

## Pourquoi la signature minisign a été abandonnée

La conception d’origine de Barking ajoutait une seconde clé. Après la publication par la CI, le mainteneur devait reconstruire la release chez lui et signer `SHA256SUMS` avec une clé [minisign](https://jedisct1.github.io/minisign/) gardée hors ligne. Un attaquant aurait alors eu besoin de deux compromissions : GitHub et la clé du mainteneur.

Cette étape a été retirée avant la première release, dans la pull request qui a automatisé les releases ([NaKoCorp/Barking#41](https://github.com/NaKoCorp/Barking/pull/41)). Aucune release n’avait encore été signée : il n’y avait rien à migrer. La raison est simple : le mainteneur ne voulait aucune étape de signature manuelle, et toute la publication automatisée dans la CI/CD.

Ce qui a été perdu, dit tel quel : **GitHub est la seule racine de confiance des deux premières étapes de vérification.** Les sommes de contrôle viennent d’une release GitHub, et les attestations sont signées par l’infrastructure de GitHub.

Ce qui porte le poids à la place, c’est la reconstruction. Le mainteneur reconstruit chaque release en local après sa publication ; `docs/RELEASING.md` la décrit comme le seul contrôle fait hors de GitHub. Et n’importe qui peut en faire autant.

## Vérifier une release en une minute, la reconstruire en six

Il vous faut `git`, `gh` 2.68.0 ou plus récent (la première version qui accepte `--source-ref`) et, pour la reconstruction, Docker. Clonez le dépôt et récupérez les tags, pour que le script compare le commit attesté avec le vôtre :

```sh
git clone https://github.com/NaKoCorp/Barking.git && cd Barking
git fetch --tags
scripts/verify-release.sh 0.9.0
```

La version s’écrit sans son `v` :

```text
1/3 binary checksums…
2/3 provenance attestations…
3/3 rebuild: not requested (--rebuild)
Version 0.9.0 verified ✓
```

Sur un MacBook Air (Apple M4) avec une connexion domestique, il a fallu 42 secondes, surtout pour les neuf allers-retours vers l’API des attestations. Au moindre écart, le script affiche `FAILURE at step « … »` et sort avec le code 1. N’utilisez pas le binaire dans ce cas.

Passons à la partie qui ne repose pas sur GitHub :

```sh
scripts/verify-release.sh 0.9.0 --rebuild
```

La reconstruction utilise l’environnement de build enregistré dans le tag (`repro-build.sh`, le Dockerfile, `.xcode-version`, `rust-toolchain.toml`, extraits par `git archive`), jamais celui de votre copie de travail. Chaque cible Linux est construite nativement sur sa propre architecture, jamais en émulation : un Mac Apple Silicon reconstruit donc `aarch64-unknown-linux-musl` dans Docker. La cible macOS demande `rustup` et l’Xcode exact de `.xcode-version`. Cette machine a un Xcode plus récent, et le script le dit au lieu de faire semblant :

```text
1/3 binary checksums…
2/3 provenance attestations…
3/3 local rebuild…
notice: aarch64-apple-darwin is not rebuilt on this machine: Xcode/SDK differs from the CI's (here: Xcode 27.2, SDK 27.2; CI: Xcode 26.6, SDK 26.5, see .xcode-version).
notice: for this target, trust rests on the CI double build, the provenance attestation and the independent rebuilds (barking-rebuilds). Only this machine's Linux targets are rebuilt and compared.
rebuilding aarch64-unknown-linux-musl (build environment of tag v0.9.0)…
…
Version 0.9.0 verified ✓
```

Le `…` remplace la sortie de Docker et de Cargo pendant le build. Sur le même MacBook Air, avec un cache Docker vide, l’ensemble a pris 5 minutes 35 secondes, presque entièrement de compilation. Seule `aarch64-unknown-linux-musl` a été reconstruite et comparée ici : la cible `x86_64` demande une machine Linux x86-64, et la cible macOS l’Xcode exact.

Un piège si vous reconstruisez à la main. Le binaire embarque l’horodatage du commit via `SOURCE_DATE_EPOCH`. Un commit recréé ou modifié avec le même contenu a un autre horodatage, et donne un autre binaire. Si vos sommes diffèrent, vérifiez d’abord que `git rev-parse v0.9.0^{commit}` donne `c41eddfb592ce5d7b99c6299727439d3ef48de57`.

## Images de conteneur, vérifiées par digest

Chaque release publie aussi `ghcr.io/nakocorp/barking-node` et `ghcr.io/nakocorp/barking-push`, pour `linux/amd64` et `linux/arm64`, avec les tags `X.Y.Z`, `X.Y` et `latest` (une pré-version n’a que son tag exact). Chaque image contient le binaire statique de la release et rien d’autre, sur une base vide, et tourne sous l’utilisateur non privilégié `65532`. L’image est construite à partir des fichiers mêmes de la release, et le build contrôle chaque binaire contre `SHA256SUMS` une fois de plus.

Le workflow de release atteste chaque digest d’image. Un tag peut pointer plus tard vers une autre image ; un digest, non. Lisez donc le digest de l’index, vérifiez-le et lancez l’image par son digest :

```sh
docker buildx imagetools inspect ghcr.io/nakocorp/barking-node:0.9.0
gh attestation verify oci://ghcr.io/nakocorp/barking-node@sha256:<digest> -R NaKoCorp/Barking \
  --signer-workflow NaKoCorp/Barking/.github/workflows/release.yml \
  --source-ref refs/tags/v0.9.0 --deny-self-hosted-runners
docker pull ghcr.io/nakocorp/barking-node@sha256:<digest>
```

Au moment d’écrire, ces commandes ne vont pas jusque-là : les paquets ne sont pas encore publics, et un `docker buildx imagetools inspect` anonyme répond `401 Unauthorized`. En attendant, et de toute façon si vous préférez ne pas dépendre de GitHub, vérifiez la release avec `--rebuild` et construisez l’image vous-même à partir des fichiers vérifiés, avec `docker/node.Dockerfile`. [Faire tourner un relais Barking](/fr/blog/faire-tourner-un-relais-barking/) montre comment.

## Le modèle de confiance, honnêtement

La vérification montre qu’un binaire correspond à son source. Elle ne dit rien de la sûreté de ce source : Barking est un prototype et n’a pas été audité. Voici sur quoi repose chaque contrôle.

| Contrôle | Repose sur | Détecte | Ne détecte pas |
|---|---|---|---|
| Sommes de contrôle (`SHA256SUMS`) | les releases GitHub | un téléchargement corrompu ou remplacé | tout ce que publie celui qui contrôle la release |
| Attestations de provenance | l’OIDC de GitHub et la signature Sigstore | un binaire construit ailleurs, par un autre workflow, depuis un autre tag ou commit, ou sur un runner auto-hébergé | une compromission de GitHub, de ses runners ou de `release.yml` ; un compte de mainteneur détourné |
| Double build en CI | les runners GitHub | le non-déterminisme du build | la même compromission sur les deux copies |
| Votre reconstruction | votre machine, Docker, l’image et les APK épinglés | un binaire qui ne vient pas du source tagué | les cibles que votre machine ne peut pas reconstruire ; les failles du source lui-même |
| Reconstructions indépendantes | les machines et les clés d’autres personnes | la même chose, pour qui ne peut pas reconstruire | rien encore : personne n’en publie pour l’instant |

Les limites connues, à la v0.9.0 :

- **Le binaire macOS n’est pas notarié**, et le reconstruire demande un Xcode bien précis.
- **D’anciens paquets Alpine peuvent disparaître** des miroirs publics. Reconstruire dans plusieurs années demandera une archive de ces paquets, ou de l’image de build.
- **Les releases ne sont pas encore immuables sur GitHub.** Le réglage du dépôt est désactivé ; le ruleset protège les tags, pas les fichiers des releases.
- **Il n’y a pas de mises à jour automatiques.** Quand elles viendront, une mise à jour ne sera installée que si la release est authentique et sa version strictement plus récente que celle installée, ce qui empêche de forcer un retour à une version vulnérable.
- **Une app de l’App Store ne peut pas être vérifiée.** Apple chiffre puis re-signe chaque binaire. L’app iOS n’est pas encore publiée, et il n’existe pas d’app Android.

## Devenir reconstructeur indépendant

Le modèle ne tient, pour ceux qui ne peuvent pas reconstruire, que si plusieurs autres personnes le font, sur des machines qu’elles contrôlent. `docs/VERIFYING.md` fixe le format d’un résultat, pour que les résultats se comparent :

```text
version: 0.9.0
target: aarch64-unknown-linux-musl
sha256: <checksum of the binary you built>
identical: yes
date: 2026-11-29
```

Signez-le avec une clé à vous (un commit signé suffit) et faites connaître votre clé publique. Publiez aussi vos résultats `identical: no` : c’est précisément ce qui donne l’alerte.

Ces entrées sont destinées à un dépôt `barking-rebuilds`, qui n’existe pas encore. En attendant, ouvrez une issue sur [NaKoCorp/Barking](https://github.com/NaKoCorp/Barking/issues) avec votre entrée et la machine utilisée.

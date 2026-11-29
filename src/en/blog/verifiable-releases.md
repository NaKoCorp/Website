---
title: Releases you can verify, without a signing key
description: "No maintainer key signs a Barking release: two identical builds, GitHub provenance attestations, and a rebuild you can run yourself."
date: 2026-11-29
translationKey: verifiable-releases
tags: [barking, security, devsecops, supply-chain]
barking: true
draft: false
cta: Rebuild the latest release, then publish what you got.
---
## No maintainer key signs a Barking release

No maintainer key signs a Barking release. A release is published only when two builds of each target come out identical, byte for byte. GitHub then attests where each binary came from, and you can rebuild the same bytes on your own machine, which is the one check that does not depend on GitHub.

A release holds three programs, `barking-cli`, `barking-node` (the relay) and `barking-push` (the iOS notification relay), for three targets: `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl` and `aarch64-apple-darwin`. That is nine binaries, plus one `SHA256SUMS` file. The project's [`README.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/README.md) and [`docs/VERIFYING.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/docs/VERIFYING.md) say it plainly: GitHub is the only root of trust of the first two verification steps, and the rebuild is the counter-check.

This article follows Barking [v0.9.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.9.0) (commit `c41eddf`), published on 28 November 2026. Every command below was run against it.

## From a pull request title to a published release

Nobody builds a release on a laptop. Every step, from a pull request title to the container images, runs in GitHub Actions.

<figure>
{% diagram "release-pipeline" %}
<figcaption>From a merged pull request to published binaries and images. A single difference between the two builds stops the release.</figcaption>
</figure>

1. **The title is the changelog.** Pull requests are squash-merged, so their title becomes the commit message. A required check, `PR title`, refuses anything that is not a [Conventional Commits](https://www.conventionalcommits.org/) title: `fix` raises the patch version, `feat` the minor one.
2. **A release pull request follows `main`.** On every push, release-please opens or updates a pull request titled `chore(main): release X.Y.Z`. It carries the single version in `[workspace.package]` of `Cargo.toml`, the matching `Cargo.lock` and the new section of `CHANGELOG.md`.
3. **Merging it creates the tag.** release-please then creates the tag `vX.Y.Z` and a draft release. It does so with a dedicated GitHub App, not with `GITHUB_TOKEN`: a tag created with `GITHUB_TOKEN` starts no workflow, so the release would never run.
4. **The tag starts `release.yml`.** A `release tags` ruleset restricts who can create `v*` tags and forbids moving or deleting them.
5. **Check, build twice, compare, attest, publish.** The workflow checks that the tag sits on `main` and matches the workspace version, builds every target twice, compares the copies, attests each binary, attaches the nine files and `SHA256SUMS` to the draft, and only then publishes it. A release is never visible without its files.
6. **Images last.** Once the release is out, the same files go into two container images on ghcr.io, which are attested too.

For v0.9.0, the tag check started at 13:11:45 UTC and the release was published at 13:22:17. The images were pushed a minute later. Most of those ten minutes are the double build.

Every third-party action in the workflows is pinned by commit SHA, and the permissions that can sign (`id-token: write`, `attestations: write`) exist only in the publication and image jobs. Only the image jobs get `packages: write`.

## Two builds that must agree

Each target is built twice, as copy `a` and copy `b`, on two fresh runners. Then [`scripts/compare-copies.sh`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/scripts/compare-copies.sh) compares them byte by byte. Any difference stops the release, and the procedure in [`docs/RELEASING.md`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/docs/RELEASING.md) is explicit about what to do then: do not work around it.

<figure>
{% diagram "two-copies" %}
<figcaption>Two copies per target, on fresh runners of the same provider. They must be identical before anything is published.</figcaption>
</figure>

[`scripts/repro-build.sh`](https://github.com/NaKoCorp/Barking/blob/v0.9.0/scripts/repro-build.sh) fixes everything that usually drifts:

- **The Linux toolchain is an image pinned by digest.** `docker/repro.Dockerfile` starts from `rust:1.99.1-alpine3.24@sha256:44819b27…`, and every APK package installed on top has its exact version listed in `docker/apk/build.txt`. A missing version fails the build.
- **Time is the commit's time.** `SOURCE_DATE_EPOCH` is the timestamp of the commit being built (`git log -1 --format=%ct`), so the build date never leaks in.
- **Paths are rewritten.** `--remap-path-prefix` replaces the build directory and the Cargo home with fixed paths, so a binary does not remember where it was built.
- **Linux binaries are static musl.** Nothing depends on the system's C library.
- **macOS is native, with a frozen Xcode.** `.xcode-version` pins the runner (`macos-26`), Xcode 26.6 and the SDK 26.5. The workflow fails if the SDK differs.
- **No OpenSSL, no SQLCipher.** The script refuses to build if the dependency tree of the node or of the push relay contains either of them. TLS goes through rustls.

One detail worth knowing: the two kinds of targets do not use the same compiler. The Linux binaries come from the image's Rust 1.99.1 (`RUSTUP_TOOLCHAIN=1.99.1` overrides `rust-toolchain.toml` inside the container). The macOS binary is built natively with the channel in `rust-toolchain.toml`, 1.100.0. Each is reproducible with its own compiler.

Now the honest part. Copies `a` and `b` run on the same infrastructure, under the same runner label (`ubuntu-26.04`, `ubuntu-26.04-arm` or `macos-26`). The double build catches non-determinism: a timestamp, a random seed, a path that slipped in. It does not catch a compromised GitHub, because both copies would be compromised the same way.

## What an attestation proves, and what it does not

After the comparison, the publication job calls [`actions/attest-build-provenance`](https://github.com/actions/attest-build-provenance) on each binary. The result is a Sigstore signature issued to that workflow run through GitHub's OIDC identity. Nobody holds the key: it exists for the run and is bound to it.

`scripts/verify-release.sh` checks each of the nine attestations with `gh attestation verify` and four constraints:

```sh
gh attestation verify "$file" -R NaKoCorp/Barking \
  --signer-workflow NaKoCorp/Barking/.github/workflows/release.yml \
  --source-ref refs/tags/v0.9.0 \
  --source-digest "$commit_of_your_tag" \
  --deny-self-hosted-runners
```

- `--signer-workflow`: the binary was produced by `release.yml` and no other workflow.
- `--source-ref`: from the tag `v0.9.0`.
- `--source-digest`: from the commit that the tag points to in your own clone. A tag moved after the release is rejected.
- `--deny-self-hosted-runners`: on a runner hosted by GitHub, not on a machine someone plugged in.

Precise, but still a statement made by GitHub. `docs/VERIFYING.md` lists what it does not cover: a compromise of GitHub, of its runners or of the release workflow. And whoever takes over a maintainer account can publish a release that passes both the checksum and the attestation steps.

## Why the minisign signature was dropped

The original design of Barking had a second key in the loop. After the CI published a release, the maintainer would rebuild it locally and sign `SHA256SUMS` with an offline [minisign](https://jedisct1.github.io/minisign/) key. An attacker would then have needed two compromises: GitHub and the maintainer's key.

That step was removed before the first release, in the pull request that automated releases ([NaKoCorp/Barking#41](https://github.com/NaKoCorp/Barking/pull/41)). No release had been signed yet, so there was nothing to migrate. The reason is simple: the maintainer wanted no manual signing step, and the whole publication automated in CI/CD.

What was lost, said as it is: **GitHub is the only root of trust of the first two verification steps.** The checksums come from a GitHub release, and the attestations are signed by GitHub's infrastructure.

What carries the weight instead is the rebuild. The maintainer rebuilds every release locally after it is published; `docs/RELEASING.md` calls it "the only check made outside GitHub". And anyone else can do the same.

## Verify a release in a minute, rebuild it in six

You need `git`, `gh` 2.68.0 or newer (the first version with `--source-ref`) and, for the rebuild, Docker. Clone the repository and fetch the tags, so the script can compare the attested commit with yours:

```sh
git clone https://github.com/NaKoCorp/Barking.git && cd Barking
git fetch --tags
scripts/verify-release.sh 0.9.0
```

The version goes without its `v`:

```text
1/3 binary checksums…
2/3 provenance attestations…
3/3 rebuild: not requested (--rebuild)
Version 0.9.0 verified ✓
```

On a MacBook Air (Apple M4) on a home connection, this took 42 seconds, most of it nine round trips to the attestation API. If anything is off, the script prints `FAILURE at step « … »` and exits with code 1. Do not use the binary in that case.

Now the part that does not rest on GitHub:

```sh
scripts/verify-release.sh 0.9.0 --rebuild
```

The rebuild uses the build environment recorded in the tag (`repro-build.sh`, the Dockerfile, `.xcode-version`, `rust-toolchain.toml`, extracted with `git archive`), never the one in your working copy. Each Linux target is built natively on its own architecture, never under emulation, so an Apple Silicon Mac rebuilds `aarch64-unknown-linux-musl` in Docker. The macOS target needs `rustup` and the exact Xcode of `.xcode-version`. This machine has a newer Xcode, and the script says so instead of pretending:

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

The `…` stands for the Docker and Cargo output of the build. On the same MacBook Air, with an empty Docker cache, the whole run took 5 minutes 35 seconds, almost all of it compiling. Only `aarch64-unknown-linux-musl` was rebuilt and compared here; the `x86_64` target needs an x86-64 Linux machine, and the macOS one the exact Xcode.

One trap if you rebuild by hand. The binary embeds the commit timestamp through `SOURCE_DATE_EPOCH`. A recreated or amended commit with the same content has another timestamp, so it produces another binary. If your checksums differ, first check that `git rev-parse v0.9.0^{commit}` gives `c41eddfb592ce5d7b99c6299727439d3ef48de57`.

## Container images, verified by digest

Each release also publishes `ghcr.io/nakocorp/barking-node` and `ghcr.io/nakocorp/barking-push`, for `linux/amd64` and `linux/arm64`, tagged `X.Y.Z`, `X.Y` and `latest` (a pre-release only gets its exact tag). Each image holds the static binary of the release and nothing else, on an empty base, running as the unprivileged user `65532`. The image is built from the very files attached to the release, and the build checks each binary against `SHA256SUMS` once more.

The release workflow attests each image digest. A tag can move to another image; a digest cannot. So read the digest of the index, verify it, and run the image by digest:

```sh
docker buildx imagetools inspect ghcr.io/nakocorp/barking-node:0.9.0
gh attestation verify oci://ghcr.io/nakocorp/barking-node@sha256:<digest> -R NaKoCorp/Barking \
  --signer-workflow NaKoCorp/Barking/.github/workflows/release.yml \
  --source-ref refs/tags/v0.9.0 --deny-self-hosted-runners
docker pull ghcr.io/nakocorp/barking-node@sha256:<digest>
```

At the time of writing, these commands do not get that far: the packages are not public yet, and an anonymous `docker buildx imagetools inspect` answers `401 Unauthorized`. Until they are, and in any case if you would rather not depend on GitHub, verify the release with `--rebuild` and build the image yourself from the verified files with `docker/node.Dockerfile`. [Run a Barking relay](/en/blog/run-a-barking-relay/) walks through it.

## The honest trust model

The verification shows that a binary matches its source. It says nothing about whether the source is safe: Barking is a prototype and has not been audited. Here is what each check rests on.

| Check | Rests on | Catches | Misses |
|---|---|---|---|
| Checksums (`SHA256SUMS`) | GitHub releases | a corrupted or swapped download | anything published by whoever controls the release |
| Provenance attestations | GitHub's OIDC and Sigstore signing | a binary built elsewhere, by another workflow, from another tag or commit, or on a self-hosted runner | a compromise of GitHub, its runners or `release.yml`; a hijacked maintainer account |
| Double build in CI | GitHub runners | non-determinism in the build | the same compromise on both copies |
| Your rebuild | your machine, Docker, the pinned image and APKs | a binary that does not come from the tagged source | targets your machine cannot rebuild; flaws in the source itself |
| Independent rebuilds | other people's machines and keys | the same, for people who cannot rebuild | nothing yet: nobody publishes them so far |

The known limits, as of v0.9.0:

- **The macOS binary is not notarized**, and rebuilding it needs one exact Xcode.
- **Old Alpine packages can disappear** from public mirrors. A rebuild years from now needs an archive of them, or of the build image.
- **Releases are not immutable on GitHub yet.** The repository setting is off; the tag ruleset protects the tags, not the release assets.
- **There are no automatic updates.** When they come, an update will only be installed if the release is authentic and its version strictly newer than the installed one, which blocks rollbacks to a vulnerable version.
- **An App Store app cannot be verified.** Apple encrypts and re-signs each binary. The iOS app has not shipped yet, and there is no Android app.

## Become an independent rebuilder

The model holds for people who cannot rebuild only if several other people do, on machines they control. `docs/VERIFYING.md` fixes the format of a result, so results can be compared:

```text
version: 0.9.0
target: aarch64-unknown-linux-musl
sha256: <checksum of the binary you built>
identical: yes
date: 2026-11-29
```

Sign it with a key of your own (a signed commit is enough) and make your public key known. Publish your `identical: no` results too: that is exactly what raises the alarm.

These entries are meant for a `barking-rebuilds` repository, which does not exist yet. Until it does, open an issue on [NaKoCorp/Barking](https://github.com/NaKoCorp/Barking/issues) with your entry and the machine you used.

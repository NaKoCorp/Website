---
title: A Rust core inside an iOS app
description: "Blocking UniFFI calls, a tokio runtime and a file lock per call, no panic across the border: how Barking's Rust core fits in an iOS extension."
date: 2026-12-30T10:00:00+01:00
translationKey: rust-core-ios
tags: [barking, rust, ios, swift, architecture]
barking: true
draft: false
cta: Read and criticise crates/barking-ffi and scripts/build-xcframework.sh, in an issue or a pull request. If you build iOS apps, run scripts/test-ios.sh build on your Mac and report what breaks.
---
## One crate is the whole surface

Barking's iPhone app does not reimplement the messenger in Swift. Identity, sessions, the encrypted database and the sync with relays are Rust, the same code the command-line client runs. Swift draws the screens and asks the core for things.

The app calls one Rust crate, [`barking-ffi`](https://github.com/NaKoCorp/Barking/tree/v0.17.0/crates/barking-ffi), and that crate's rules are few:

- Every exported function is **blocking**. Swift calls them off the main thread, one at a time.
- Every call takes the database's file lock, opens the core, works, closes it and gives the lock back. Nothing stays open between two calls.
- No panic crosses into Swift.

That model is simple on purpose, and it fits inside a Notification Service Extension: measured on an iPhone 13 Pro, the extension peaks at **3.3 MB** of memory, median of 12 wake-ups.

This article describes the code as it is in [v0.17.0](https://github.com/NaKoCorp/Barking/releases/tag/v0.17.0) (commit `fee9890`). The iOS app is not published yet: neither on the App Store nor on a public TestFlight ([#64](https://github.com/NaKoCorp/Barking/issues/64)). An Android app is planned on the same crate ([#13](https://github.com/NaKoCorp/Barking/issues/13)); none exists today.

<figure>
{% diagram "layers" %}
<figcaption>The app and its notification extension both reach the core through barking-ffi, the only crate exposed to them. The database and its lock file sit in the App Group they share.</figcaption>
</figure>

The core itself, `barking-core`, has no network code; `barking-net` holds the dialers and the sync. Neither depends on UniFFI. Only `barking-ffi` does, with `crate-type = ["staticlib", "lib"]` and [UniFFI](https://mozilla.github.io/uniffi-rs/) 0.33.0. On the Swift side, only `BarkingKit`, the framework the app and its extensions share, calls the generated bindings.

## Blocking on purpose

UniFFI can export `async` functions and map them onto Swift's `async`. Barking does not use that: no exported function is `async`. A call that touches the network builds its own tokio runtime, a single-threaded one, and closes it before it returns. This is [`block_on`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/net.rs#L372-L380), whole:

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

[`SHUTDOWN`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/net.rs#L244) is one second. Building a runtime per call costs little next to a network round trip, and in exchange:

- **One thread, predictable memory.** A `current_thread` runtime runs on the calling thread and starts no worker pool. That matters most in the extension, where memory is tight.
- **Nothing survives a suspension.** iOS freezes an app in the background without warning. A long-lived runtime would hold sockets, timers and tasks across that freeze; a runtime that dies with its call holds nothing.
- **No executor crosses the border.** Swift sees a function that returns a value or throws. Swift Concurrency on one side and tokio on the other never have to agree on anything.

## One call at a time, one lock per call

The app and its notification extension are two processes. They share one SQLCipher database in the App Group container, and only one of them may have it open at a time.

The lock is a file, `barking.lock`, next to the database. [`DbLock::acquire`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lock.rs#L40-L68) takes an exclusive, non-blocking `flock` on it, tries again every 20 ms until its timeout, then returns `Locked`. Every call runs in [`with_core`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/device.rs#L432-L440): take the lock, open the core, run, close the core, release the lock, in that order.

<figure>
{% diagram "call-lifecycle" %}
<figcaption>A sync call, from the outside in. Each span opens inside the one above it and closes before it: the lock is released only after the core and its runtime are gone.</figcaption>
</figure>

Opening the core on every call sounds expensive, and it would be with a passphrase: SQLCipher would derive the key with PBKDF2 each time. Barking keeps a random 32-byte key in the keychain and hands it to SQLCipher raw (`PRAGMA key = "x'…'"`), so opening skips the derivation.

Why not keep the database open? Because of `0xdead10cc`. iOS kills an app that is suspended while it holds a file lock in a shared container. The lock must be gone before suspension, and the surest way is that no call ever outlives its own work.

The waits come from [`Budget.swift`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/BarkingKit/Budget.swift):

| Budget | Value | Why |
|---|---|---|
| Lock wait in the app | 10 s | A send during a sync waits for it instead of failing |
| Sync in the app | 8 s | A sync holds the lock: sync plus the 1 s shutdown stay under 10 s |
| Lock wait in the extension | 2 s | Past that, the push shows as it came: "New message" |
| Extension work, from its start | 17 s | 5 s of margin on the 25 s iOS grants |

One refinement since the first version: a sync opens its lock to reads of its own process. A screen that opens during a sync [joins its lock](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lock.rs#L80-L91) and reads through a read-only connection instead of waiting. Writes, and the other process, still wait. It is still one `flock`.

## The Swift side

[`CoreService`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/BarkingKit/CoreService.swift#L4-L7) is an `actor`, and the only holder of the FFI `Device`. It sends calls one at a time, never runs two syncs together, and publishes every change as a `CoreChange` on an `AsyncStream`. Screens listen to that stream and reload their `@Observable` models; none of them touches the `Device`.

Each call goes through [`DeviceCall.run`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/apple/Barking/DeviceCall.swift#L4-L17):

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

The background task (`beginBackgroundTask`) asks iOS for time to finish a call that started just before the user left the app. `Task.detached` takes the blocking call off the main thread and off the actor's executor. The notification extension has no `UIApplication`, so it does its work on `DispatchQueue.global(qos: .userInitiated)`. It opens its identity with `Device.at`, which takes no lock and reads nothing, so its 2 seconds of lock wait go to the sync alone.

For tests, `CoreService` takes a `DeviceHandle` (the protocol the real `Device` conforms to) and a `CallRunner`. Unit tests give it a fake device and runners of their own, so `CoreService` is tested without any Rust.

## No panic crosses the border

A Rust panic that unwinds into Swift is undefined behaviour. Every exported call goes through [`guard`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/lib.rs#L72-L78):

```rust
pub(crate) fn guard<T>(
    f: impl FnOnce() -> Result<T, BarkingError> + UnwindSafe,
) -> Result<T, BarkingError> {
    catch_unwind(f).unwrap_or_else(|_| Err(BarkingError::internal("panic")))
}
```

The panic becomes `Internal`, and its message is dropped: it could hold a contact name or a piece of a message. A test, `panic_becomes_internal`, panics with `"secret detail"` and checks that the word is not in the error.

There was a catch. `catch_unwind` does nothing when panics abort, and the workspace's `release` profile has `panic = "abort"`, for reproducible builds of the CLI and the node. So the XCFramework uses its own profile, [`release-apple`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/Cargo.toml#L128-L138):

```toml
[profile.release-apple]
inherits = "release"
panic = "unwind"
```

Errors reach Swift as a typed `enum`: `Locked`, `NotFound`, `InvalidInput`, `Storage`, `Network`, `Internal`, then cases the screens act on (`NoSession`, `ContactBlocked`, `TooSoon { retry_at }` and others; [`error.rs`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/crates/barking-ffi/src/error.rs)). The technical detail goes to the logs, never to the screen.

## Building the XCFramework

[`scripts/build-xcframework.sh`](https://github.com/NaKoCorp/Barking/blob/v0.17.0/scripts/build-xcframework.sh) is 68 lines. In order, it:

1. **Requires rustup,** and puts the cargo of the pinned toolchain first in `PATH`: the iOS standard libraries come from rustup, even when Homebrew's Rust is installed.
2. **Exports `IPHONEOS_DEPLOYMENT_TARGET=26.0`,** for rustc and for the C code the `cc` crate compiles: SQLCipher and OpenSSL are built from source (rusqlite's `bundled-sqlcipher-vendored-openssl`).
3. **Builds `barking-ffi`** for `aarch64-apple-ios` and `aarch64-apple-ios-sim`, with the `dev` profile or, with `--release`, `release-apple`.
4. **Generates the Swift bindings** with `uniffi-bindgen generate --library`, a three-line binary behind the crate's `bindgen` feature, so the generator matches the library's UniFFI version.
5. **Writes one headers folder per slice** with a `module.modulemap`, then runs `xcodebuild -create-xcframework`.
6. **Writes the profile name** to `target/apple/PROFILE`. A build script in the Xcode project reads it, and the `Bench` and `Release` configurations refuse a `dev` library: nobody measures unoptimised Rust by accident.

The Xcode project is not versioned either: XcodeGen generates it from `apple/project.yml`. No `.pbxproj` merge conflicts.

To build it yourself, from a clone of [Barking](https://github.com/NaKoCorp/Barking) at v0.17.0, on a Mac with Xcode, rustup and XcodeGen:

<div class="term">
<div class="term-bar"><i></i><i></i><i></i><span>barking</span></div>

```sh
scripts/build-xcframework.sh            # dev, both slices
scripts/build-xcframework.sh --release  # release-apple
scripts/test-ios.sh build
```

</div>

On 2026-12-30, from a clean clone at `fee9890`, on an Apple M4 (Xcode 27.3, Rust 1.100.1 as `rust-toolchain.toml` pins it), trimmed to the lines that end each step (one `Finished` per slice, paths shortened):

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

Wall-clock times, cold caches: 3 min 58 s for the `dev` XCFramework, 7 min 26 s for `release-apple` (one codegen unit and fat LTO, inherited from `release`), 2 min 36 s for `test-ios.sh build`. Your times will differ with the machine; the order should not.

## Does it fit in an extension?

This was the question that decided the design. A Notification Service Extension gets about 24 MB of memory, and 25 seconds before iOS shows the push as it came. Barking set itself a target of 20 MB. If the Rust core with SQLCipher and a QUIC connection had not fitted, the extension would have shown "New message" and nothing more.

It was measured on 2026-11-05 ([#12](https://github.com/NaKoCorp/Barking/issues/12)): an iPhone 13 Pro, a `Bench` build (optimised Swift, `release-apple` Rust), one `barking-node` on the local network, 12 wake-ups, the app killed before each one.

<figure>
{% diagram "extension-budget" %}
<figcaption>Peak memory and total time of the extension, drawn to scale against their limits. iPhone 13 Pro, 12 wake-ups, 2026-11-05.</figcaption>
</figure>

- **Peak memory** (`phys_footprint`): 3.3 MB median, 3.7 MB at most. SQLCipher and one QUIC connection add under 1 MB to what the process uses before any work.
- **Time** from wake-up to notification ready: 259 ms median, 1.3 s at most. Almost all of it is the network fetch.
- **The notification** showed the sender and the text 12 times out of 12.

Those are easy conditions: one node on the local network, one message per push. Over the internet, or with several messages, the fetch takes longer; nothing in the memory grows with the network. Only one model was measured: the iPhone 12 and devices with less memory were not. For what the push carries and who learns what, see [Push notifications without telling Apple who you talk to](/en/blog/push-without-apple/).

## Testing across the border

Three levels, each with its own job:

- **Rust:** `crates/barking-ffi/tests`, 19 files. They create and reopen identities, check typed errors, send between two `Device`s, hold the lock from one side and check that the other waits then gets `Locked`, and sync against a real `barking-node` started by the test harness.
- **The bridge:** `BridgeTests`, in XCTest on the simulator. It creates an identity through the generated Swift, reopens it with `Device.open(config:)`, and checks that a bad contact card throws `BarkingError.InvalidInput`.
- **The app:** `scripts/test-ios.sh build|unit|ui|tour|all`. `build` regenerates the project and the XCFramework only when they are stale, then builds for testing once; the other commands run their test plans without rebuilding.

CI runs the `apple` job on `macos-26` when a change touches `apple/`, the crates or the build script: the simulator slice (`--sim-only`), then `build`, `unit`, `ui` and `tour en`. The simulator does not enforce the extension's memory limit: it checks that things work, not that they fit.

## What is still rough

- **The generated bindings** predate Swift's strict concurrency checks, so `BarkingKit` builds with `SWIFT_STRICT_CONCURRENCY: minimal`.
- **The simulator slice is arm64 only.** There is none for the simulator on an Intel Mac.
- **The team identifier and keychain group** will change when the app moves to an organisation's Apple account.
- **One device measured.** The extension's numbers come from an iPhone 13 Pro; older models remain to be checked during the TestFlight beta.
- **Barking is a prototype,** not externally audited, and relays see the IP addresses of clients, as the [README](https://github.com/NaKoCorp/Barking/blob/v0.17.0/README.md) says.

The key in the Secure Enclave, the app lock and wiping are for another article; the session cryptography is in [Post-quantum from day one](/en/blog/post-quantum-from-day-one/).

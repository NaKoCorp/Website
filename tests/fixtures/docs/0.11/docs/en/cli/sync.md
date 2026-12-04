---
title: Syncing
description: Fetch new messages from the network.
---

## Syncing

The sync command pulls new messages.

<!-- figure: sync-cycle -->

> [!NOTE]
> Sync reads from every relay in your node list, one after the other.

## Run a sync

1. **Check your nodes.** List the relays the CLI will ask.

   ```sh
   barking node list
   ```

2. **Pull new messages.** Each relay returns the packets addressed to your mailbox.

   ```sh
   barking sync --verbose
   ```

3. **Read them.** New messages show in the conversation list.

> [!WARNING]
> A relay you do not trust still sees when your mailbox is asked for.

## Options

| Option | Default | Meaning |
|---|---|---|
| `--verbose` | off | Print each relay and how many packets it returned. |
| `--node <addr>` | all | Ask one relay only. |

![The conversation list after a sync](../../assets/screens/x-light.png)

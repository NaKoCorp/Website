---
title: Synchronisation
description: Récupérer les nouveaux messages du réseau.
---

## Synchronisation

La commande sync récupère les nouveaux messages.

<!-- figure: sync-cycle -->

> [!NOTE]
> La synchronisation interroge chaque relais de votre liste, l’un après l’autre.

## Lancer une synchronisation

1. **Vérifiez vos nœuds.** Listez les relais que la CLI va interroger.

   ```sh
   barking node list
   ```

2. **Récupérez les nouveaux messages.** Chaque relais renvoie les paquets adressés à votre boîte.

   ```sh
   barking sync --verbose
   ```

3. **Lisez-les.** Les nouveaux messages apparaissent dans la liste des conversations.

> [!WARNING]
> Un relais auquel vous ne faites pas confiance voit quand même que votre boîte est interrogée.

## Options

| Option | Défaut | Rôle |
|---|---|---|
| `--verbose` | non | Affiche chaque relais et le nombre de paquets renvoyés. |
| `--node <addr>` | tous | N’interroge qu’un relais. |

![La liste des conversations après une synchronisation](../../assets/screens/x-light.png)

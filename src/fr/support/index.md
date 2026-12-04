---
title: Assistance
description: Ajouter un contact, le vérifier, lier un appareil, garder son identité, comprendre les statuts des messages et nous contacter.
lang: fr
altUrl: /en/support/
eyebrow: assistance
layout: layouts/page.njk
eleventyComputed:
  layout: "{{ 'layouts/redirect.njk' if docs.versions.length else 'layouts/page.njk' }}"
permalink: /fr/support/
updated: 2026-11-19
---

Barking est une messagerie chiffrée de bout en bout, sans numéro de téléphone ni serveur central. Elle nécessite un iPhone sous iOS 26 ou plus récent. C’est un prototype : il n’a pas fait l’objet d’un audit externe, ne vous y fiez donc pas encore pour des communications sensibles.

**Besoin d’aide ?** Écrivez à [support@nakocorp.com](mailto:support@nakocorp.com). Ne nous envoyez jamais votre phrase de récupération : nous ne vous la demanderons jamais.

## Premiers pas

Ouvrez Barking et touchez **Créer mon identité**, puis choisissez le nom que verront vos contacts. Barking affiche ensuite votre phrase de récupération : 24 mots, affichés une seule fois. Notez-les sur papier et gardez-les hors ligne, jamais dans une capture d’écran ni une app de notes. Ils sont le seul moyen de retrouver votre identité sur un nouvel iPhone.

## Ajouter un contact

Barking n’a pas d’annuaire : vous ajoutez des personnes que vous connaissez, en personne ou par un lien de confiance.

- **En personne :** touchez **Ajouter un contact**. L’un ouvre **Mon code**, l’autre **Scanner**.
- **À distance :** ouvrez **Mon code** et touchez **Partager mon lien**, puis envoyez-le par un canal de confiance. Ouvrir le lien dans Barking ajoute la carte.

Seule une personne dont vous avez ajouté la carte peut vous écrire.

## Vérifier un contact

Ouvrez la conversation, touchez le nom du contact et comparez avec lui le code de sécurité, à voix haute, en personne ou lors d’un appel de confiance. Si les chiffres correspondent, touchez **Les chiffres sont identiques** : personne ne s’interpose entre vous. Le même code s’affiche sur tous vos appareils liés : une seule vérification suffit. S’ils ne correspondent pas, n’envoyez rien de sensible et comparez à nouveau.

## Statuts des messages

- **En attente** : le message est scellé et enregistré sur votre iPhone, en attente de réseau.
- **Sur le réseau** : un relais le garde pour votre contact.
- **Reçu** : l’appareil de votre contact l’a confirmé (deux coches).
- **Non distribué** : aucune confirmation n’est revenue avant l’expiration du message, au bout de 7 jours environ. Touchez **Réessayer** pour l’envoyer à nouveau.

## Notifications

Réglages › Notifications. Avec les **Notifications instantanées**, un nouveau message réveille votre iPhone. L’aperçu peut montrer le nom et le texte, le nom seulement, ou simplement « Nouveau message ». Le texte est déchiffré sur votre iPhone, jamais par un serveur. Sans notifications instantanées, les messages arrivent quand vous ouvrez l’app ou quand iOS l’actualise.

## Lier un autre appareil

Réglages › Appareils liés › **Lier un nouvel appareil** (8 appareils au plus). Sur le nouvel appareil, touchez **Lier à un appareil existant** et scannez le code affiché, puis touchez **Scanner le code du nouvel appareil** sur le premier. Le code est valable 10 minutes et ne sert qu’une fois. Vous pouvez aussi transférer l’historique chiffré.

## iPhone perdu ou nouvel iPhone

Sur le nouvel iPhone, touchez **Restaurer avec 24 mots** et saisissez votre phrase. Votre identité revient, mais pas vos contacts ni votre historique : ils n’existent que sur vos appareils. Si vous avez un autre appareil lié, liez plutôt le nouvel iPhone depuis celui-ci.

## Bloquer un contact

Touchez le nom du contact dans la conversation, puis **Bloquer ce contact**. Ses messages ne vous parviennent plus et la conversation disparaît, sur tous vos appareils. Cette personne n’est pas prévenue, mais ses messages restent marqués comme non distribués de son côté. Pour revenir en arrière : Réglages › Contacts bloqués › **Débloquer**.

## Verrouiller et effacer

Réglages › Sécurité. **Verrouiller Barking** demande Face ID, Touch ID ou le code de l’iPhone pour ouvrir l’app ; tant qu’elle est verrouillée, les notifications indiquent seulement « Nouveau message ». **Effacer Barking** supprime tout sur cet iPhone. Vos contacts n’en sont pas avertis, et il vous faudra vos 24 mots pour retrouver votre identité.

## Confidentialité

Consultez la [politique de confidentialité](/fr/confidentialite/). L’écran Transparence, dans les Réglages, montre ce que l’app a fait et qui a pu voir quoi.

## Signaler un problème

- **Un bug ou une question :** [support@nakocorp.com](mailto:support@nakocorp.com), ou une issue sur [GitHub](https://github.com/nakocorp/barking/issues). Précisez votre modèle d’iPhone et votre version d’iOS, et n’incluez jamais votre phrase de récupération.
- **Une faille de sécurité :** signalez-la en privé comme indiqué dans la [politique de sécurité](https://github.com/nakocorp/barking/security/policy) du projet.

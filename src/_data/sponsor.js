// The sponsor page's figures (src/en/sponsor, src/fr/soutenir): the goal and
// its steps, and the GitHub Sponsors tiers, in both languages. The figures
// are the ones the page states; change them here and in its text together.
// Amounts are US dollars, as on GitHub Sponsors.

export default {
  url: "https://github.com/sponsors/NaKoCorp",
  // The monthly goal, and what each part of it pays for: the 6-relay core,
  // the relays beyond it today, then the OVHcloud backups.
  goal: 50,
  steps: [
    { usd: 35, key: "core" },
    { usd: 45, key: "network" },
    { usd: 50, key: "backups" },
  ],
  // The page converts euros to dollars at the rate of its own "€41.45
  // (about $45)", to place what was received on the goal.
  usdPerEur: 45 / 41.45,
  monthly: [
    { name: "Puppy", usd: 3, en: "Sponsor badge on your GitHub profile", fr: "Badge de sponsor sur votre profil GitHub" },
    { name: "Relay Keeper", usd: 6, relays: 1, en: "Pays for one relay, about what it costs", fr: "Finance un relais, à peu près son coût" },
    { name: "Good Boy", usd: 10, en: "Your name in <a href=\"https://github.com/NaKoCorp/Barking/blob/main/BACKERS.md\"><code>BACKERS.md</code></a>", fr: "Votre nom dans <a href=\"https://github.com/NaKoCorp/Barking/blob/main/BACKERS.md\"><code>BACKERS.md</code></a>" },
    { name: "Pack Member", usd: 25, en: "Your name in the Barking README, and a monthly update: what shipped, what's next, where the money went", fr: "Votre nom dans le README de Barking, et un point mensuel : ce qui est sorti, la suite, où est allé l’argent" },
    { name: "Audit Backer", usd: 100, en: "Goes to the audit fund. Your logo or avatar in the README and on this site, thanks in the release notes", fr: "Va au fonds d’audit. Votre logo ou avatar dans le README et sur ce site, remerciements dans les notes de version" },
    { name: "Organization", usd: 500, en: "Large logo at the top of the README and on this site, a quarterly call about the roadmap", fr: "Grand logo en tête du README et sur ce site, un appel trimestriel sur la feuille de route" },
  ],
  once: [
    { name: "Buy us a bone", usd: 5, relays: 1, en: "One relay for almost a month", fr: "Un relais pendant presque un mois" },
    { name: "The whole network", usd: 40, relays: 6, en: "The 6-relay core for a month", fr: "Le socle de 6 relais pendant un mois" },
    { name: "Audit fund", usd: 250, audit: true, en: "Part of the security audit, with your name in <code>BACKERS.md</code> and the release notes", fr: "Une part de l’audit de sécurité, avec votre nom dans <code>BACKERS.md</code> et les notes de version" },
  ],
};

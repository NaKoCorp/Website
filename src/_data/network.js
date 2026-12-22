// The last census of the Barking network (see lib/network.js), for the
// network page and /network/nodes.json. The file comes from the Pages
// workflow (scripts/census.js): the merged census of the latest Barking
// releases, empty when no relay answered. Without one, the page shows its
// empty state.
//
// NETWORK_CENSUS overrides the path (tests use a fixture).

import { readFileSync } from "node:fs";
import { byCountry, byVersion, cleanCensus, mapLayers, operatorCount } from "../../lib/network.js";

const DEFAULT_PATH = "network/nodes.json";

function load(path) {
  try {
    return cleanCensus(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

export default function () {
  const census = load(process.env.NETWORK_CENSUS || DEFAULT_PATH);
  const countries = census ? byCountry(census.nodes) : [];
  const map = mapLayers(countries);
  // A relay may sit anywhere; a country the map has no shape for is not
  // drawn, never a failed build. The page names it in words.
  if (map.missing.length) console.warn(`[network] not on the map, listed in words: ${map.missing.join(", ")}`);
  return {
    census,
    countries,
    versions: census ? byVersion(census.nodes) : [],
    operators: census ? operatorCount(census.nodes) : 0,
    map,
  };
}

// The moderation bulletin, for the moderation pages and
// /moderation/bulletin.json: see loadModeration in lib/moderation.js. The
// source (moderation/exclusions.json) is validated on every build, pull
// requests included; a bulletin is written only when one is signed, and only
// if it verifies against the keys Barking pins.
//
// MODERATION_SOURCE and MODERATION_DIR override the paths (tests).

import { loadModeration } from "../../lib/moderation.js";

export default function () {
  return loadModeration();
}

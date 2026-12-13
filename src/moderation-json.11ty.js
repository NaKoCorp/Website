// /moderation/bulletin.json: the signed moderation bulletin, byte for byte as
// it was signed and verified (src/_data/moderation.js). Not written by a
// build that has none (pull requests).
export const data = {
  eleventyExcludeFromCollections: true,
  eleventyComputed: {
    permalink: (data) => (data.moderation.bulletin ? "/moderation/bulletin.json" : false),
  },
};

export function render({ moderation }) {
  return moderation.bulletin;
}

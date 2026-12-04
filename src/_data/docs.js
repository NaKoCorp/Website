// The Barking documentation (see lib/docs.js), cached per release in
// .docs-cache/ by the Pages workflow. BARKING_DOCS_DIR overrides the path
// (tests use a fixture). Without a cache, the site has no docs pages.

import { loadDocs } from "../../lib/docs.js";

export default loadDocs(process.env.BARKING_DOCS_DIR || ".docs-cache");

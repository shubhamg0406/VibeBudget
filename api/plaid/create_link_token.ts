import { authenticatedRoute } from "../../src/server/http.js";
import { handleCreateLinkToken } from "../../src/server/plaid.js";

export default authenticatedRoute("POST", "Failed to create link token.", handleCreateLinkToken);

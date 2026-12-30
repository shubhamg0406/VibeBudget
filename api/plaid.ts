import { authenticatedRoute } from "../src/server/http.js";
import { handlePlaidAction } from "../src/server/plaid.js";

export default authenticatedRoute("POST", "Plaid request failed.", handlePlaidAction);

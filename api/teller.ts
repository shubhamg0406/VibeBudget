import { authenticatedRoute } from "../src/server/http.js";
import { handleTellerAction } from "../src/server/teller.js";

export default authenticatedRoute("POST", "Teller request failed.", handleTellerAction);

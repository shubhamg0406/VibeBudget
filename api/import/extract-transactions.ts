import { authenticatedRoute } from "../../src/server/http.js";
import { createOcrHandler } from "../../src/server/ocr.js";

export default authenticatedRoute("POST", "Failed to read the document.", (req, res, user) =>
  createOcrHandler({ authenticate: async () => user })(req, res));

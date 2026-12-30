import { createChatHandler } from "../src/server/aiChat.js";
import { authenticatedRoute } from "../src/server/http.js";

export default authenticatedRoute("POST", "AI request failed.", (req, res, user) =>
  createChatHandler({ authenticate: async () => user })(req, res));

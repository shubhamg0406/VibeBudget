import { getExchangeRate } from "../src/server/fx.js";
import { authenticatedRoute } from "../src/server/http.js";

export default authenticatedRoute("GET", "Failed to fetch exchange rate.", async (req, res) => {
  const rate = await getExchangeRate(req.query?.from, req.query?.to);
  res.setHeader("Cache-Control", "private, max-age=300");
  return res.json(rate);
});

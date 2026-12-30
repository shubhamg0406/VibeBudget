import { makeAccessToken, type LocalUser } from "./localSupabase";

/** Calls a Vercel function directly with a minimal request and response. */
export const callRoute = async (
  handler: (req: any, res: any) => unknown,
  { method = "POST", user, token, body, headers = {}, query = {} }: {
    method?: string; user?: LocalUser; token?: string; body?: unknown; headers?: Record<string, string>; query?: Record<string, string>;
  } = {},
) => {
  const bearer = token ?? (user ? makeAccessToken(user) : undefined);
  const result = { status: 200, body: undefined as any, headers: {} as Record<string, string> };
  const res = {
    status(code: number) { result.status = code; return res; },
    json(payload: unknown) { result.body = payload; return res; },
    setHeader(name: string, value: string) { result.headers[name] = value; return res; },
    end() { return res; },
  };
  await handler({ method, body, query, headers: { ...headers, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) } }, res);
  return result;
};

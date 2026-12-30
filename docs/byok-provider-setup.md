# Provider setup

All providers are optional. Prices and terms change, so check the provider before you rely on them.

## AI (Settings → Advanced → AI assistant)

| | Get a key | Cost |
|---|---|---|
| Gemini | [Google AI Studio](https://aistudio.google.com/apikey) | Free tier with rate limits |
| DeepSeek | [platform.deepseek.com](https://platform.deepseek.com) | Prepaid |

The key is saved in your profile. A question sends your transactions, income and categories to the provider.

## Google Sheet and Drive (Settings → Google Sheet, Backup and restore)

Free. Connect Google and choose your sheet. It can stay private. A sheet that is already shared by link can be read without connecting. Access lasts about an hour, then you connect again; your answers are kept. The sheet is never changed. Self-hosters: see [Self-hosting](self-hosting.md#2-google-sign-in).

## Plaid (Settings → Bank)

- **Sandbox** is free and uses made-up banks. Log in with `user_good` / `pass_good`.
- **Production** (real banks) needs approval by Plaid. Newer US and Canadian teams have a free Trial plan with up to 10 bank connections; after that it is pay as you go.
- The old Development environment was shut down in 2024.

Enter your client ID and secret, then connect. OAuth banks may also need your website added under Allowed redirect URIs in the Plaid dashboard.

## Teller (Settings → Bank)

- **Sandbox** is free and needs only an application ID. Log in with `username` / `password`.
- **Development** is free for up to 100 connections to real US banks. It needs the certificate and private key from the Teller dashboard.
- **Production** is paid.

Both bank feeds need `PLAID_ENCRYPTION_PEPPER` on the server.

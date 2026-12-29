# Hosted vs self-hosted

| | Hosted | Self-hosted |
|---|---|---|
| Setup | None | About an hour |
| Cost | Free | Free on Supabase and Vercel free plans |
| Who runs the database | The project owner, who could technically see the data | You |
| AI | Shared daily allowance, or your own key | Your own key |
| Bank feeds | Your own Plaid or Teller account | Same |
| Backups | Run by the owner, plus your own exports | You set up [`ops/backup`](../ops/backup/README.md) |

Choose hosted to try it out. Choose self-hosted if you do not want anyone else to hold your financial data.

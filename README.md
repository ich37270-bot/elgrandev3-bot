# ElgrandeV3 Bot – Railway Deployment

## Schritt 1: GitHub Repo erstellen
1. Geh auf [github.com](https://github.com) → **New repository**
2. Name: `elgrandev3-bot` → **Create repository**
3. Lade alle Dateien aus diesem Ordner hoch (drag & drop)

## Schritt 2: Railway einrichten
1. Geh auf [railway.app](https://railway.app) → **Login with GitHub**
2. Klick **New Project** → **Deploy from GitHub repo**
3. Wähle dein `elgrandev3-bot` Repo aus

## Schritt 3: PostgreSQL hinzufügen
1. Im Railway-Projekt: **+ New** → **Database** → **PostgreSQL**
2. Klick auf die Datenbank → **Variables** → kopiere `DATABASE_URL`

## Schritt 4: Environment Variables setzen
Im Railway-Projekt → dein Bot-Service → **Variables** → folgende eintragen:

| Variable | Wert |
|----------|------|
| `DISCORD_BOT_TOKEN` | Dein Bot Token |
| `DISCORD_CLIENT_ID` | `1524023017737289898` |
| `DISCORD_CLIENT_SECRET` | Dein Client Secret |
| `DISCORD_GUILD_ID` | `1522577618828922983` |
| `DISCORD_VERIFY_ROLE_ID` | `1522577618837307515` |
| `DATABASE_URL` | Von Railway PostgreSQL |
| `DISCORD_AUTH_URL` | `https://DEINE-URL.up.railway.app/auth/discord` |

## Schritt 5: Redirect URI updaten
1. Geh zu [discord.com/developers/applications](https://discord.com/developers/applications)
2. ElgrandeV3 → **OAuth2** → **Redirects**
3. Füge hinzu: `https://DEINE-URL.up.railway.app/auth/discord/callback`

## Fertig! 🎉
Der Bot läuft jetzt 24/7 ohne dass du irgendetwas offen lassen musst.

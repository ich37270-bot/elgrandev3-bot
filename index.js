import {
  Client,
  GatewayIntentBits,
  ActivityType,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";
import express from "express";
import pg from "pg";
import { randomBytes } from "crypto";

const { Pool } = pg;

// ─── Config ───────────────────────────────────────────────────────────────────
const BOT_TOKEN        = process.env.DISCORD_BOT_TOKEN;
const CLIENT_ID        = process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET    = process.env.DISCORD_CLIENT_SECRET;
const GUILD_ID         = process.env.DISCORD_GUILD_ID;
const VERIFY_ROLE_ID   = process.env.DISCORD_VERIFY_ROLE_ID ?? "1522577618837307515";
const PORT             = process.env.PORT ?? 3000;
const DISCORD_API      = "https://discord.com/api/v10";
const AUTH_URL         = process.env.DISCORD_AUTH_URL ?? `http://localhost:${PORT}/auth/discord`;
const REDIRECT_URI     = AUTH_URL.replace("/auth/discord", "/auth/discord/callback");

// ─── Database ─────────────────────────────────────────────────────────────────
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS discord_tokens (
      user_id      TEXT PRIMARY KEY,
      username     TEXT NOT NULL,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at   TIMESTAMPTZ,
      saved_at     TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  console.log("✅ Database ready");
}

async function saveToken({ userId, username, accessToken, refreshToken, expiresAt }) {
  await pool.query(`
    INSERT INTO discord_tokens (user_id, username, access_token, refresh_token, expires_at)
    VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (user_id) DO UPDATE SET
      username=$2, access_token=$3, refresh_token=$4, expires_at=$5, saved_at=NOW()
  `, [userId, username, accessToken, refreshToken, expiresAt]);
}

async function getAllTokens() {
  const { rows } = await pool.query("SELECT * FROM discord_tokens");
  return rows;
}

// ─── Discord Bot ───────────────────────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

async function registerCommands() {
  const commands = [
    new SlashCommandBuilder()
      .setName("addall")
      .setDescription("Fügt alle gespeicherten Nutzer zum Server hinzu")
      .addStringOption(opt =>
        opt.setName("server_id")
          .setDescription("Server-ID (leer = Standard-Server)")
          .setRequired(false)
      ).toJSON(),
    new SlashCommandBuilder()
      .setName("setup")
      .setDescription("Sendet die Verifizierungs-Nachricht in diesen Kanal")
      .toJSON(),
  ];
  const rest = new REST().setToken(BOT_TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands });
  console.log("✅ Slash commands registered");
}

async function assignRole(userId, guildId = GUILD_ID) {
  await fetch(`${DISCORD_API}/guilds/${guildId}/members/${userId}/roles/${VERIFY_ROLE_ID}`, {
    method: "PUT",
    headers: { Authorization: `Bot ${BOT_TOKEN}` },
  });
}

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Bot online: ${c.user.tag}`);
  c.user.setPresence({
    status: "online",
    activities: [{ name: "Auth System", type: ActivityType.Watching }],
  });
  await registerCommands();
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  // /setup
  if (interaction.commandName === "setup") {
    if (!interaction.memberPermissions?.has("Administrator")) {
      return interaction.reply({ flags: 64, content: "❌ Nur für Admins." });
    }
    const embed = new EmbedBuilder()
      .setTitle("🛡️ Server Verifizierung")
      .setDescription("Klicke auf den Button unten, um dich zu verifizieren und Zugang zum Server zu erhalten.")
      .addFields(
        { name: "ℹ️ Anleitung", value: "Klicke auf den Button unten um Zugang zum Server zu erhalten." },
        { name: "🔒 Server Sicherheit", value: "Diese Verifizierung schützt den Server vor Bots." },
      )
      .setColor(0x5865f2)
      .setFooter({ text: "Powered by ElgrandeV2" })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel("Verify")
        .setStyle(ButtonStyle.Link)
        .setURL(AUTH_URL)
        .setEmoji("✅")
    );

    await interaction.channel?.send({ embeds: [embed], components: [row] });
    await interaction.reply({ flags: 64, content: "✅ Verifizierungs-Nachricht gesendet!" });
  }

  // /addall
  if (interaction.commandName === "addall") {
    if (!interaction.memberPermissions?.has("Administrator")) {
      return interaction.reply({ flags: 64, content: "❌ Nur für Admins." });
    }
    await interaction.deferReply({ flags: 64 });
    const targetGuildId = interaction.options.getString("server_id") ?? GUILD_ID;

    try {
      const tokens = await getAllTokens();
      if (!tokens.length) return interaction.editReply("⚠️ Keine gespeicherten Nutzer.");

      await interaction.editReply(`⏳ Füge **${tokens.length}** Nutzer hinzu...`);
      const results = { added: 0, alreadyIn: 0, failed: 0 };

      for (const t of tokens) {
        try {
          const res = await fetch(`${DISCORD_API}/guilds/${targetGuildId}/members/${t.user_id}`, {
            method: "PUT",
            headers: { Authorization: `Bot ${BOT_TOKEN}`, "Content-Type": "application/json" },
            body: JSON.stringify({ access_token: t.access_token }),
          });
          if (res.status === 201 || res.status === 204) {
            res.status === 201 ? results.added++ : results.alreadyIn++;
            await assignRole(t.user_id, targetGuildId);
          } else {
            results.failed++;
          }
          await new Promise(r => setTimeout(r, 500));
        } catch { results.failed++; }
      }

      await interaction.editReply(
        `✅ **Fertig!**\n➕ Hinzugefügt: **${results.added}**\n✔️ Bereits drin: **${results.alreadyIn}**\n❌ Fehler: **${results.failed}**\n📊 Gesamt: **${tokens.length}**`
      );
    } catch (err) {
      console.error(err);
      await interaction.editReply("❌ Fehler beim Hinzufügen.");
    }
  }
});

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    await member.send(`👋 Hallo **${member.user.username}**!\n\nKlicke auf den Link um dich zu verifizieren:\n🔗 ${AUTH_URL}`);
  } catch { /* DMs disabled */ }
});

// ─── OAuth Server (Express) ────────────────────────────────────────────────────
const app = express();
const pendingStates = new Map();

app.get("/auth/discord", (_req, res) => {
  const state = randomBytes(32).toString("hex");
  pendingStates.set(state, Date.now() + 5 * 60 * 1000);
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "identify guilds.join",
    state,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

app.get("/auth/discord/callback", async (req, res) => {
  const { code, state } = req.query;
  const expiry = pendingStates.get(state);
  if (!expiry || Date.now() > expiry) return res.status(403).send(errorPage("Ungültiger State."));
  pendingStates.delete(state);
  if (!code) return res.status(400).send(errorPage("Kein Code erhalten."));

  try {
    // Exchange code – retry on 429
    let tokenRes;
    for (let i = 1; i <= 4; i++) {
      tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI }),
      });
      if (tokenRes.status !== 429) break;
      const wait = Number(tokenRes.headers.get("retry-after") ?? i * 2) * 1000;
      await new Promise(r => setTimeout(r, wait));
    }

    if (!tokenRes.ok) {
      console.error("Token exchange failed:", tokenRes.status);
      return res.status(500).send(errorPage("Token-Austausch fehlgeschlagen. Bitte erneut versuchen."));
    }

    const { access_token, refresh_token, expires_in } = await tokenRes.json();
    const expiresAt = new Date(Date.now() + expires_in * 1000);

    // Get user info
    const userRes = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } });
    const user = await userRes.json();

    // Save to DB
    await saveToken({ userId: user.id, username: user.username, accessToken: access_token, refreshToken: refresh_token, expiresAt });
    console.log(`✅ Token saved: ${user.username}`);

    // Add to guild
    const joinRes = await fetch(`${DISCORD_API}/guilds/${GUILD_ID}/members/${user.id}`, {
      method: "PUT",
      headers: { Authorization: `Bot ${BOT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ access_token }),
    });

    if (joinRes.status === 201 || joinRes.status === 204) {
      // Assign role
      const roleRes = await fetch(`${DISCORD_API}/guilds/${GUILD_ID}/members/${user.id}/roles/${VERIFY_ROLE_ID}`, {
        method: "PUT",
        headers: { Authorization: `Bot ${BOT_TOKEN}` },
      });
      if (roleRes.status === 204) console.log(`✅ Role assigned: ${user.username}`);
      else console.warn(`⚠️ Role failed (${roleRes.status}): ${user.username}`);
      res.send(successPage(user.global_name ?? user.username));
    } else {
      res.status(500).send(errorPage(`Server-Beitritt fehlgeschlagen (${joinRes.status}).`));
    }
  } catch (err) {
    console.error(err);
    res.status(500).send(errorPage("Unbekannter Fehler."));
  }
});

app.get("/health", (_req, res) => res.json({ status: "ok" }));

// ─── HTML Pages ───────────────────────────────────────────────────────────────
function successPage(name) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><title>Verifiziert</title>
  <style>*{margin:0;padding:0;box-sizing:border-box}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f0f17;font-family:'Segoe UI',sans-serif;color:#fff}.card{background:#1a1a2e;border:1px solid #5865f2;border-radius:16px;padding:48px 40px;text-align:center;max-width:420px;width:90%;box-shadow:0 0 40px rgba(88,101,242,.3)}.icon{font-size:64px;margin-bottom:20px}h1{font-size:24px;margin-bottom:12px;color:#5865f2}p{color:#b0b3c1;font-size:15px;line-height:1.6}.u{color:#fff;font-weight:600}</style>
  </head><body><div class="card"><div class="icon">✅</div><h1>Erfolgreich!</h1><p>Hey <span class="u">${name}</span>,<br/>du wurdest erfolgreich verifiziert und zum Server hinzugefügt.</p></div></body></html>`;
}

function errorPage(msg) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"><title>Fehler</title>
  <style>*{margin:0;padding:0;box-sizing:border-box}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f0f17;font-family:'Segoe UI',sans-serif;color:#fff}.card{background:#1a1a2e;border:1px solid #ed4245;border-radius:16px;padding:48px 40px;text-align:center;max-width:420px;width:90%;box-shadow:0 0 40px rgba(237,66,69,.3)}.icon{font-size:64px;margin-bottom:20px}h1{font-size:24px;margin-bottom:12px;color:#ed4245}p{color:#b0b3c1;font-size:15px;line-height:1.6}</style>
  </head><body><div class="card"><div class="icon">❌</div><h1>Fehler</h1><p>${msg}</p></div></body></html>`;
}

// ─── Start ────────────────────────────────────────────────────────────────────
await initDb();
app.listen(PORT, () => console.log(`✅ Server läuft auf Port ${PORT}`));
await client.login(BOT_TOKEN);

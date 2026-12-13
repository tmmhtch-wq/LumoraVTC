require("dotenv").config();

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const cookieSession = require("cookie-session");
const { createDatabase } = require("./database");
const multer = require("multer");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");

const app = express();
const port = Number(process.env.PORT || 3000);
const root = __dirname;
const publicDir = path.join(root, "public");
const isNetlifyRuntime = process.env.LUMORA_STORAGE === "netlify";
const isVercelRuntime = process.env.VERCEL === "1";
const usesRemoteStorage = isNetlifyRuntime || isVercelRuntime;
const uploadDir = path.resolve(process.env.UPLOADS_DIR || path.join(publicDir, "uploads"));
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, "data"));
if (!usesRemoteStorage) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const db = createDatabase({
  dataDir,
  netlify: isNetlifyRuntime,
  remote: isVercelRuntime,
  connectionString: isVercelRuntime
    ? (process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL || process.env.NETLIFY_DATABASE_URL)
    : (isNetlifyRuntime ? process.env.NETLIFY_DATABASE_URL : undefined),
});

const defaults = {
  total_drivers: "0",
  total_convoys: "0",
  total_distance: "0",
  truckersmp_url: process.env.TRUCKERSMP_VTC_URL || "https://truckersmp.com/vtc",
  partnership_url: process.env.PARTNERSHIP_URL || "https://discord.com/channels/",
  hero_intro: "A welcoming community of drivers who believe every journey is better together.",
  story: "Lumora Logistics was founded around a simple idea: the best miles are the ones we share. We bring relaxed, friendly drivers together for memorable journeys across Europe and America.",
  mission: "To create a welcoming place where drivers can grow, make friends, and enjoy every convoy—whether it is your first or your hundredth.",
  difference: "No pressure, no egos. Just thoughtful convoys, helpful teammates, and the freedom to drive your way.",
  community: "From first-time drivers to seasoned road captains, there is always a place for you in our convoy.",
};
const databaseReady = db.ready.then(async () => {
  for (const [key, value] of Object.entries(defaults)) {
    await db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING", [key, value]);
  }
}).catch(error => {
  console.error("Database initialization failed", {
    code: error.code || null,
    message: error.message,
    runtime: isVercelRuntime ? "vercel" : "local",
  });
  throw error;
});
app.locals.ready = databaseReady;
const settings = async () => ({
  ...Object.fromEntries((await db.all("SELECT key, value FROM settings")).map(row => [row.key, row.value])),
  discord_url: "https://discord.gg/Tc7YdK4Wae",
  radio_url: "https://rtradio.netlify.app/",
});
const rolesConfig = () => (process.env.AUTHORIZED_ROLES || "").split(",").map(entry => {
  const [name, id] = entry.split(":").map(value => value.trim());
  return { name, id };
}).filter(role => role.name && role.id);
const discordClientId = () => process.env.DISCORD_CLIENT_ID || process.env.DISCORD_APPLICATION_ID || "1581374697440805008";
const isHttpsUrl = value => {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
};
const hasDiscordCallbackPath = value => {
  try { return new URL(value).pathname === "/auth/discord/callback"; } catch { return false; }
};
const isProduction = process.env.NODE_ENV === "production"
  || (isVercelRuntime && process.env.VERCEL_ENV === "production");
const productionAuthConfigurationIssues = isProduction ? [
  ...(!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 ? ["SESSION_SECRET (at least 32 characters)"] : []),
  ...(!process.env.DISCORD_CLIENT_SECRET ? ["DISCORD_CLIENT_SECRET"] : []),
  ...(!process.env.DISCORD_BOT_TOKEN ? ["DISCORD_BOT_TOKEN"] : []),
  ...(!process.env.DISCORD_GUILD_ID ? ["DISCORD_GUILD_ID"] : []),
  ...(!rolesConfig().length ? ["AUTHORIZED_ROLES"] : []),
  ...(!isHttpsUrl(process.env.BASE_URL) ? ["BASE_URL (HTTPS URL)"] : []),
  ...(!isHttpsUrl(process.env.DISCORD_REDIRECT_URI) || !hasDiscordCallbackPath(process.env.DISCORD_REDIRECT_URI)
    ? ["DISCORD_REDIRECT_URI (HTTPS URL ending in /auth/discord/callback)"]
    : []),
] : [];
if (productionAuthConfigurationIssues.length) {
  console.error("Discord authentication is not configured for production:", productionAuthConfigurationIssues);
}
const roleFor = roleIds => rolesConfig().find(role => roleIds.includes(role.id));
const sessionDuration = 8 * 60 * 60 * 1000;
const authCookieName = "lumora_auth";
const sessionCookieKey = process.env.SESSION_SECRET || (isProduction
  ? crypto.randomBytes(32).toString("base64url")
  : "development-only-change-this-secret");
const hashToken = token => crypto.createHash("sha256").update(token).digest("hex");
const constantTimeEqual = (left, right) => {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length > 0 && leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};
const authErrors = {
  not_member: "Your Discord account is not currently a member of the Lumora Logistics server.",
  unauthorized_role: "Your Discord account does not have a role authorised for dashboard access.",
  auth_failed: "Discord sign-in could not be completed. Please try again.",
  auth_denied: "Discord sign-in was cancelled. Choose Login with Discord to try again.",
  auth_state_failed: "The secure sign-in check did not match. Start again from this site and keep the same site address open throughout sign-in.",
  oauth_token_failed: "Discord rejected the sign-in exchange. The site administrator should verify the OAuth client secret and exact callback URL in the Discord Developer Portal.",
  oauth_profile_failed: "Discord did not return the account profile needed to continue. Please try again shortly.",
  auth_setup: "Discord login is not fully configured yet. The site administrator must add the OAuth client secret and bot settings on the server.",
  bot_unavailable: "The Lumora verification bot is temporarily unavailable. Please try again shortly.",
  session_expired: "Your secure dashboard session has expired. Sign in again to continue.",
  permissions_unavailable: "We could not verify your Discord permissions. Please try again shortly.",
  unauthorized: "Sign in with an authorised Discord account to access the dashboard.",
};
const redirectAuthError = (res, code) => res.redirect(`/?page=dashboard&authError=${encodeURIComponent(code)}`);
const redirectUri = () => process.env.DISCORD_REDIRECT_URI || `${process.env.BASE_URL || `http://localhost:${port}`}/auth/discord/callback`;
const clientError = message => Object.assign(new Error(message), { status: 400 });
const validUrl = value => {
  if (!value) return "";
  if (value.startsWith("/uploads/") && path.basename(value) === value.slice("/uploads/".length)) return value;
  let parsed;
  try { parsed = new URL(value); } catch { throw clientError("Enter a valid HTTP or HTTPS URL."); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw clientError("Only HTTP and HTTPS links are allowed.");
  return parsed.href;
};

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
  fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:", "https:"],
  scriptSrc: ["'self'"], connectSrc: ["'self'"], upgradeInsecureRequests: null,
} } }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieSession({
  name: "lumora_oauth",
  keys: [sessionCookieKey],
  httpOnly: true,
  sameSite: "lax",
  secure: isProduction,
  maxAge: 10 * 60 * 1000,
}));
app.use(async (req, res, next) => {
  try {
    await databaseReady;
    const cookie = (req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(`${authCookieName}=`));
    const token = cookie ? cookie.slice(authCookieName.length + 1) : "";
    req.authToken = token;
    req.authSession = token ? await db.get("SELECT * FROM auth_sessions WHERE token_hash=?", [hashToken(token)]) : null;
    req.authSessionExpired = Boolean(req.authSession && Number(req.authSession.expires_at) <= Date.now());
    if (req.authSessionExpired) {
      await db.run("DELETE FROM auth_sessions WHERE token_hash=?", [hashToken(token)]);
      req.authSession = null;
      res.clearCookie(authCookieName, { path: "/", httpOnly: true, secure: isProduction, sameSite: "lax" });
    }
    next();
  } catch (error) {
    next(error);
  }
});
let uploadStorePromise;
const getUploadStore = () => {
  if (!uploadStorePromise) uploadStorePromise = (async () => {
    if (isVercelRuntime) {
      if (!process.env.BLOB_READ_WRITE_TOKEN) {
        const error = new Error("Missing required Vercel Blob configuration: BLOB_READ_WRITE_TOKEN.");
        error.status = 503;
        throw error;
      }
      const blob = await import("@vercel/blob");
      return {
        async set(filename, buffer, options) {
          const pathname = `lumora-uploads/${filename}`;
          const blobEntry = await blob.put(pathname, buffer, {
            access: "public",
            contentType: options?.metadata?.contentType,
            addRandomSuffix: false,
            allowOverwrite: true,
          });
          return blobEntry;
        },
        async getWithMetadata(filename) {
          const pathname = `lumora-uploads/${filename}`;
          const result = await blob.list({ prefix: pathname, limit: 1 });
          const entry = result.blobs.find(item => item.pathname === pathname);
          if (!entry) return null;
          const response = await fetch(entry.url, { signal: AbortSignal.timeout(7000) });
          if (!response.ok) return null;
          return {
            data: await response.arrayBuffer(),
            metadata: { contentType: entry.contentType || response.headers.get("content-type") || undefined },
          };
        },
        async delete(filename) {
          const pathname = `lumora-uploads/${filename}`;
          const result = await blob.list({ prefix: pathname, limit: 10 });
          const matching = result.blobs.filter(item => item.pathname === pathname).map(item => item.url);
          if (matching.length) await blob.del(matching);
        },
      };
    }
    const { getStore } = await import("@netlify/blobs");
    return getStore("lumora-uploads");
  })();
  return uploadStorePromise;
};
app.get("/uploads/:filename", async (req, res, next) => {
  if (!usesRemoteStorage) return next();
  if (path.basename(req.params.filename) !== req.params.filename) return res.sendStatus(404);
  try {
    const store = await getUploadStore();
    const entry = await store.getWithMetadata(req.params.filename, { type: "arrayBuffer" });
    if (!entry || !entry.data) return res.sendStatus(404);
    const extension = path.extname(req.params.filename).toLowerCase();
    const contentType = entry.metadata?.contentType || ({
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".gif": "image/gif",
    }[extension] || "application/octet-stream");
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.type(contentType).send(Buffer.from(entry.data));
  } catch (error) {
    next(error);
  }
});
app.use("/uploads", express.static(uploadDir, { index: false }));
app.use(express.static(publicDir, { index: false }));

const upload = multer({
  storage: usesRemoteStorage ? multer.memoryStorage() : multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) return cb(clientError("Upload a JPG, PNG, WEBP, or GIF image."));
    cb(null, true);
  },
});

app.get("/api/public", async (_req, res, next) => {
  try {
    await databaseReady;
    const [allEvents, gallery, partners, reviews, siteSettings] = await Promise.all([
      db.all("SELECT * FROM events ORDER BY date ASC"),
      db.all("SELECT * FROM gallery ORDER BY sort_order ASC, created_at DESC"),
      db.all("SELECT * FROM partners WHERE enabled=1 ORDER BY sort_order ASC, lower(name)"),
      db.all("SELECT id, username, avatar, rating, review, created_at FROM reviews WHERE status='approved' ORDER BY created_at DESC"),
      settings(),
    ]);
    res.json({
      settings: siteSettings,
      gallery,
      events: allEvents,
      partners,
      reviews,
      reviewStats: { count: reviews.length, average: reviews.length ? reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length : 0 },
    });
  } catch (error) {
    console.error("Public API request failed", {
      code: error.code || null,
      message: error.message,
      route: "/api/public",
    });
    next(error);
  }
});

async function discordPermissions(discordId) {
  if (!process.env.DISCORD_BOT_TOKEN || !process.env.DISCORD_GUILD_ID) return { ok: false, code: "bot_unavailable" };
  let response;
  try {
    response = await fetch(`https://discord.com/api/v10/guilds/${process.env.DISCORD_GUILD_ID}/members/${discordId}`, {
      headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(7000),
    });
  } catch (error) {
    console.error("Discord bot permission request failed", error);
    return { ok: false, code: "bot_unavailable" };
  }
  if (response.status === 404) return { ok: false, code: "not_member" };
  if (!response.ok) {
    console.error("Discord bot permission check failed", { status: response.status });
    return { ok: false, code: response.status === 401 || response.status === 403 || response.status === 429 || response.status >= 500 ? "bot_unavailable" : "permissions_unavailable" };
  }
  let member;
  try { member = await response.json(); } catch { return { ok: false, code: "permissions_unavailable" }; }
  if (!Array.isArray(member.roles) || member.roles.some(role => typeof role !== "string")) return { ok: false, code: "permissions_unavailable" };
  const role = roleFor(member.roles);
  return role ? { ok: true, role } : { ok: false, code: "unauthorized_role" };
}

async function clearAuthSession(req, res) {
  if (req.authToken) await db.run("DELETE FROM auth_sessions WHERE token_hash=?", [hashToken(req.authToken)]);
  res.clearCookie(authCookieName, { path: "/", httpOnly: true, secure: isProduction, sameSite: "lax" });
  req.authSession = null;
  req.authToken = "";
}

async function verifyCurrentSession(req, res) {
  if (!req.authSession) return { ok: false, code: req.authSessionExpired ? "session_expired" : "unauthorized" };
  const permission = await discordPermissions(req.authSession.discord_id);
  if (!permission.ok) {
    if (permission.code === "not_member" || permission.code === "unauthorized_role") await clearAuthSession(req, res);
    return permission;
  }
  await db.run("UPDATE auth_sessions SET role=? WHERE token_hash=?", [permission.role.name, hashToken(req.authToken)]);
  req.authSession.role = permission.role.name;
  return permission;
}

function csrfValid(req) {
  const supplied = req.get("X-CSRF-Token") || "";
  const expected = req.authSession?.csrf_token || "";
  return constantTimeEqual(supplied, expected);
}

app.get("/", async (req, res, next) => {
  if (req.query.page !== "dashboard") return res.sendFile(path.join(publicDir, "index.html"));
  if (typeof req.query.authError === "string") return res.sendFile(path.join(publicDir, "index.html"));
  if (!req.authSession) return redirectAuthError(res, req.authSessionExpired ? "session_expired" : "unauthorized");
  try {
    const permission = await verifyCurrentSession(req, res);
    if (!permission.ok) return redirectAuthError(res, permission.code);
    res.sendFile(path.join(publicDir, "index.html"));
  } catch (error) { next(error); }
});
app.get("/dashboard", (_req, res) => res.redirect("/?page=dashboard"));

app.get("/api/me", async (req, res, next) => {
  try {
    if (!req.authSession) return res.json({
      authenticated: false,
      error: req.authSessionExpired ? "session_expired" : null,
      attemptedUsername: typeof req.session?.authHint?.username === "string" ? req.session.authHint.username : null,
    });
    const permission = await verifyCurrentSession(req, res);
    if (!permission.ok) return res.json({ authenticated: false, error: permission.code });
    res.json({
      authenticated: true,
      csrfToken: req.authSession.csrf_token,
      user: {
        id: req.authSession.discord_id,
        username: req.authSession.username,
        avatar: req.authSession.avatar,
        role: permission.role.name,
      },
    });
  } catch (error) {
    next(error);
  }
});

app.get("/auth/discord", (req, res) => {
  if (productionAuthConfigurationIssues.length) return redirectAuthError(res, "auth_setup");
  const state = crypto.randomBytes(24).toString("hex");
  delete req.session.authHint;
  req.session.oauthState = state;
  const params = new URLSearchParams({
    client_id: discordClientId(),
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "identify",
    state,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});

app.get("/auth/discord/callback", async (req, res) => {
  try {
    if (productionAuthConfigurationIssues.length) return redirectAuthError(res, "auth_setup");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const expectedState = req.session.oauthState || "";
    if (typeof req.query.error === "string") {
      req.session = null;
      const denied = req.query.error === "access_denied";
      console.warn("Discord OAuth authorization did not complete", { reason: denied ? "access_denied" : "provider_error" });
      return redirectAuthError(res, denied ? "auth_denied" : "auth_failed");
    }
    if (!code || !constantTimeEqual(state, expectedState)) {
      console.warn("Discord OAuth state validation failed", {
        hasCode: Boolean(code),
        hasState: Boolean(state),
        hasStoredState: Boolean(expectedState),
      });
      req.session = null;
      return redirectAuthError(res, "auth_state_failed");
    }
    req.session = null;
    if (!process.env.DISCORD_CLIENT_SECRET) return redirectAuthError(res, "auth_setup");
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: discordClientId(),
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri(),
      }),
      signal: AbortSignal.timeout(7000),
    });
    const token = await tokenResponse.json().catch(() => null);
    if (!tokenResponse.ok) {
      const providerCode = typeof token?.error === "string" && /^[a-z_]{1,40}$/i.test(token.error) ? token.error : "unknown";
      console.error("Discord OAuth token exchange rejected", { status: tokenResponse.status, providerCode });
      return redirectAuthError(res, "oauth_token_failed");
    }
    if (!token || typeof token.access_token !== "string") {
      console.error("Discord OAuth token response did not contain an access token", { status: tokenResponse.status });
      return redirectAuthError(res, "oauth_token_failed");
    }
    const userResponse = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(7000),
    });
    if (!userResponse.ok) {
      console.error("Discord OAuth profile request failed", { status: userResponse.status });
      return redirectAuthError(res, "oauth_profile_failed");
    }
    const discordUser = await userResponse.json().catch(() => null);
    if (!discordUser || !/^\d{17,20}$/.test(discordUser.id || "") || typeof discordUser.username !== "string") {
      console.error("Discord OAuth profile response was invalid");
      return redirectAuthError(res, "oauth_profile_failed");
    }
    const username = discordUser.global_name || discordUser.username;
    const permission = await discordPermissions(discordUser.id);
    if (!permission.ok) {
      if (permission.code === "unauthorized_role") req.session = { authHint: { username } };
      return redirectAuthError(res, permission.code);
    }
    const defaultAvatar = Number((BigInt(discordUser.id) >> 22n) % 6n);
    const avatar = discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${defaultAvatar}.png`;
    const sessionToken = crypto.randomBytes(32).toString("base64url");
    const csrfToken = crypto.randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + sessionDuration;
    await db.run("DELETE FROM auth_sessions WHERE expires_at<=?", [Date.now()]);
    await db.run("INSERT INTO auth_sessions (token_hash, discord_id, username, avatar, role, csrf_token, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [hashToken(sessionToken), discordUser.id, username, avatar, permission.role.name, csrfToken, expiresAt]);
    res.cookie(authCookieName, sessionToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: "lax",
      path: "/",
      maxAge: sessionDuration,
    });
    await db.run(`INSERT INTO staff_logins (discord_id, username, role) VALUES (?, ?, ?)
      ON CONFLICT(discord_id) DO UPDATE SET username=excluded.username, role=excluded.role, last_seen=CURRENT_TIMESTAMP`,
    [discordUser.id, username, permission.role.name]);
    res.redirect("/?page=dashboard");
  } catch (error) {
    console.error("Discord OAuth callback failed", error);
    redirectAuthError(res, "auth_failed");
  }
});

app.post("/auth/logout", async (req, res, next) => {
  if (req.authSession && !csrfValid(req)) return res.status(403).json({ error: "Your request could not be verified. Refresh the page and try again." });
  try {
    if (req.authToken) await db.run("DELETE FROM auth_sessions WHERE token_hash=?", [hashToken(req.authToken)]);
    res.clearCookie(authCookieName, { path: "/", httpOnly: true, secure: isProduction, sameSite: "lax" });
    req.session = null;
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

const requireStaff = async (req, res, next) => {
  if (!req.authSession) return res.status(401).json({ code: req.authSessionExpired ? "session_expired" : "unauthorized", error: authErrors[req.authSessionExpired ? "session_expired" : "unauthorized"] });
  if (!csrfValid(req)) return res.status(403).json({ error: "Your request could not be verified. Refresh the page and try again." });
  try {
    const permission = await verifyCurrentSession(req, res);
    if (!permission.ok) return res.status(permission.code === "bot_unavailable" || permission.code === "permissions_unavailable" ? 503 : 403)
      .json({ code: permission.code, error: authErrors[permission.code] });
    next();
  } catch (error) { next(error); }
};
const reviewLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 3, standardHeaders: true, legacyHeaders: false, message: { error: "Please wait before submitting another review." } });
const staffLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 150, standardHeaders: true, legacyHeaders: false });

app.post("/api/reviews", reviewLimit, async (req, res, next) => {
  try {
    const username = String(req.body.username || "").trim().slice(0, 40);
    const review = String(req.body.review || "").trim().slice(0, 1200);
    const rating = Number(req.body.rating);
    const avatar = validUrl(String(req.body.avatar || "").trim());
    if (!username || username.length < 2 || review.length < 10 || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: "Enter a Discord name, a review of at least 10 characters, and a 1–5 star rating." });
    }
    const ipHash = crypto.createHash("sha256").update(`${process.env.SESSION_SECRET || "local"}:${req.ip}`).digest("hex");
    const duplicate = await db.get("SELECT id FROM reviews WHERE lower(username)=lower(?) AND ip_hash=?", [username, ipHash]);
    if (duplicate) return res.status(409).json({ error: "A review from this account has already been submitted." });
    await db.run("INSERT INTO reviews (username, avatar, rating, review, ip_hash) VALUES (?, ?, ?, ?, ?)", [username, avatar, rating, review, ipHash]);
    res.status(201).json({ message: "Thanks for sharing! Your review is awaiting staff approval." });
  } catch (error) { next(error); }
});

app.use("/api/admin", staffLimit, requireStaff);
app.get("/api/admin/overview", async (_req, res, next) => {
  try {
    const siteSettings = await settings();
    const [events, partners, gallery, reviews, pendingReviews, activity, staff] = await Promise.all([
      db.get("SELECT count(*) AS count FROM events"),
      db.get("SELECT count(*) AS count FROM partners WHERE enabled=1"),
      db.get("SELECT count(*) AS count FROM gallery"),
      db.get("SELECT count(*) AS count FROM reviews"),
      db.get("SELECT count(*) AS count FROM reviews WHERE status='pending'"),
      db.all("SELECT username, action, entity, title, created_at FROM dashboard_activity ORDER BY id DESC LIMIT 8"),
      db.all("SELECT username, role, last_seen FROM staff_logins ORDER BY last_seen DESC"),
    ]);
    const counts = {
      drivers: Number(siteSettings.total_drivers),
      events: Number(events.count),
      partners: Number(partners.count),
      gallery: Number(gallery.count),
      reviews: Number(reviews.count),
      pendingReviews: Number(pendingReviews.count),
    };
    res.json({ counts, activity, staff });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/data", async (_req, res, next) => {
  try {
    const [siteSettings, gallery, events, partners, reviews] = await Promise.all([
      settings(),
      db.all("SELECT * FROM gallery ORDER BY sort_order ASC, created_at DESC"),
      db.all("SELECT * FROM events ORDER BY date DESC"),
      db.all("SELECT * FROM partners ORDER BY sort_order ASC, lower(name)"),
      db.all("SELECT * FROM reviews ORDER BY created_at DESC"),
    ]);
    res.json({ settings: siteSettings, gallery, events, partners, reviews });
  } catch (error) {
    next(error);
  }
});

async function recordActivity(req, action, entity, entityId, title) {
  if (!req.authSession) return;
  await db.run("INSERT INTO dashboard_activity (discord_id, username, action, entity, entity_id, title) VALUES (?, ?, ?, ?, ?, ?)",
    [req.authSession.discord_id, req.authSession.username, action, entity, String(entityId ?? ""), String(title || entity).slice(0, 160)]);
}

app.put("/api/admin/settings", async (req, res, next) => {
  try {
    const allowed = Object.keys(defaults);
    await db.transaction(async tx => {
      for (const [key, value] of Object.entries(req.body)) {
        if (!allowed.includes(key)) continue;
        const text = String(value).trim();
        if (["total_drivers", "total_convoys"].includes(key) && (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)))) {
          throw clientError(`${key} must be a non-negative whole number.`);
        }
        const cleaned = key.endsWith("_url") ? validUrl(text) : text.slice(0, 1200);
        await tx.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, cleaned]);
      }
    });
    await recordActivity(req, "updated", "website settings", "", "Website settings");
    res.json({ ok: true });
  } catch (error) { next(error); }
});

const entityConfig = {
  events: { table: "events", fields: ["name", "banner", "date", "departure", "destination", "server", "distance", "description", "truckersmp_url", "rsvp_url"], required: ["name", "date", "departure", "destination", "server", "distance", "description"], urls: ["banner", "truckersmp_url", "rsvp_url"] },
  partners: { table: "partners", fields: ["name", "logo", "description", "discord_url", "website_url", "enabled"], required: ["name", "description"], urls: ["logo", "discord_url", "website_url"] },
  gallery: { table: "gallery", fields: ["image", "title", "description", "category", "featured"], required: ["image"], urls: ["image"] },
};

for (const entity of ["partners", "gallery"]) {
  app.put(`/api/admin/${entity}/order`, async (req, res, next) => {
    try {
      const { table } = entityConfig[entity];
      const ids = req.body.ids;
      if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length) {
        throw clientError("Provide the complete ordered list of item IDs.");
      }
      await db.transaction(async tx => {
        const currentIds = (await tx.all(`SELECT id FROM ${table}`)).map(row => Number(row.id));
        if (ids.length !== currentIds.length || currentIds.some(id => !ids.includes(id))) {
          throw clientError("The item order is out of date. Refresh and try again.");
        }
        for (const [index, id] of ids.entries()) {
          await tx.run(`UPDATE ${table} SET sort_order=? WHERE id=?`, [index, id]);
        }
      });
      await recordActivity(req, "reordered", entity, "", `${ids.length} ${entity}`);
      res.json({ ok: true });
    } catch (error) { next(error); }
  });
}

for (const [entity, config] of Object.entries(entityConfig)) {
  app.post(`/api/admin/${entity}/upload`, upload.single("image"), async (req, res, next) => {
    if (!req.file) return res.status(400).json({ error: "Choose an image to upload." });
    try {
      if (usesRemoteStorage) {
        const filename = `${crypto.randomUUID()}${path.extname(req.file.originalname).toLowerCase()}`;
        const store = await getUploadStore();
        await store.set(filename, req.file.buffer, { metadata: { contentType: req.file.mimetype } });
        return res.json({ url: `/uploads/${filename}` });
      }
      res.json({ url: `/uploads/${req.file.filename}` });
    } catch (error) {
      next(error);
    }
  });
  app.post(`/api/admin/${entity}`, (req, res, next) => saveEntity(entity, req, res, next));
  app.put(`/api/admin/${entity}/:id`, (req, res, next) => saveEntity(entity, req, res, next));
  app.delete(`/api/admin/${entity}/:id`, async (req, res, next) => {
    try {
      const item = await db.get(`SELECT * FROM ${config.table} WHERE id=?`, [Number(req.params.id)]);
      if (!item) return res.status(404).json({ error: "Item not found." });
      await db.run(`DELETE FROM ${config.table} WHERE id=?`, [Number(req.params.id)]);
      if (entity === "gallery" && item.image.startsWith("/uploads/")) await removeUpload(item.image);
      if (entity === "partners" && item.logo.startsWith("/uploads/")) await removeUpload(item.logo);
      await recordActivity(req, "deleted", entity, item.id, item.name || item.title || item.description);
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });
}

app.patch("/api/admin/partners/:id/visibility", async (req, res, next) => {
  if (typeof req.body.enabled !== "boolean") return res.status(400).json({ error: "Choose whether this partner should be visible." });
  try {
    const result = await db.run("UPDATE partners SET enabled=? WHERE id=?", [req.body.enabled ? 1 : 0, Number(req.params.id)]);
    if (!result.changes) return res.status(404).json({ error: "Partner not found." });
    const partner = await db.get("SELECT name FROM partners WHERE id=?", [Number(req.params.id)]);
    await recordActivity(req, req.body.enabled ? "enabled" : "disabled", "partner", req.params.id, partner.name);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

async function saveEntity(entity, req, res, next) {
  try {
    const config = entityConfig[entity];
    const data = {};
    for (const field of config.fields) {
      let value = req.body[field];
      if (field === "enabled" && value === undefined && req.method === "POST") value = true;
      if (value === undefined && req.method === "PUT") value = (await db.get(`SELECT ${field} FROM ${config.table} WHERE id=?`, [Number(req.params.id)]))?.[field];
      if (config.required.includes(field) && !String(value || "").trim()) return res.status(400).json({ error: `${field} is required.` });
      data[field] = ["featured", "enabled"].includes(field) ? (value ? 1 : 0) : String(value || "").trim().slice(0, field === "description" ? 1600 : 500);
      if (config.urls.includes(field)) data[field] = validUrl(data[field]);
    }
    if (req.method === "PUT") {
      const current = await db.get(`SELECT * FROM ${config.table} WHERE id=?`, [Number(req.params.id)]);
      if (!current) return res.status(404).json({ error: "Item not found." });
      await db.run(`UPDATE ${config.table} SET ${config.fields.map(field => `${field}=@${field}`).join(", ")} WHERE id=@id`, { ...data, id: Number(req.params.id) });
      if (entity === "gallery" && current.image.startsWith("/uploads/") && current.image !== data.image) await removeUpload(current.image);
      if (entity === "partners" && current.logo.startsWith("/uploads/") && current.logo !== data.logo) await removeUpload(current.logo);
      await recordActivity(req, "updated", entity, req.params.id, data.name || data.title || data.description);
      return res.json({ ok: true });
    }
    const nextOrder = ["gallery", "partners"].includes(entity)
      ? (await db.get(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS position FROM ${config.table}`)).position
      : null;
    const result = await db.run(`INSERT INTO ${config.table} (${config.fields.join(", ")}) VALUES (${config.fields.map(field => `@${field}`).join(", ")}) RETURNING id`, data);
    if (nextOrder !== null) await db.run(`UPDATE ${config.table} SET sort_order=? WHERE id=?`, [nextOrder, result.lastInsertRowid]);
    await recordActivity(req, "added", entity, result.lastInsertRowid, data.name || data.title || data.description);
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) { next(error); }
}

app.get("/api/admin/reviews", async (_req, res, next) => {
  try {
    res.json(await db.all("SELECT * FROM reviews ORDER BY created_at DESC"));
  } catch (error) {
    next(error);
  }
});
app.patch("/api/admin/reviews/:id", async (req, res, next) => {
  if (!["approved", "rejected"].includes(req.body.status)) return res.status(400).json({ error: "Choose approved or rejected." });
  try {
    const result = await db.run("UPDATE reviews SET status=? WHERE id=?", [req.body.status, Number(req.params.id)]);
    if (!result.changes) return res.status(404).json({ error: "Review not found." });
    const review = await db.get("SELECT username FROM reviews WHERE id=?", [Number(req.params.id)]);
    await recordActivity(req, req.body.status, "review", req.params.id, review.username);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
app.delete("/api/admin/reviews/:id", async (req, res, next) => {
  try {
    const review = await db.get("SELECT username FROM reviews WHERE id=?", [Number(req.params.id)]);
    if (!review) return res.status(404).json({ error: "Review not found." });
    await db.run("DELETE FROM reviews WHERE id=?", [Number(req.params.id)]);
    await recordActivity(req, "deleted", "review", req.params.id, review.username);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

async function removeUpload(url) {
  const filename = path.basename(url);
  if (usesRemoteStorage) {
    const store = await getUploadStore();
    await store.delete(filename);
    return;
  }
  const file = path.join(uploadDir, filename);
  if (file.startsWith(uploadDir + path.sep)) await fs.promises.rm(file, { force: true });
}

app.use((error, _req, res, _next) => {
  const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
  if (status >= 500) {
    console.error("Express request failed", {
      code: error.code || null,
      message: error.message,
      status,
      method: _req.method,
      path: _req.path,
    });
  }
  res.status(status).json({ error: status === 400 ? error.message : "Something went wrong. Please try again." });
});

if (require.main === module) {
  databaseReady.then(() => {
    app.listen(port, () => console.log(`Lumora Logistics is running at http://localhost:${port}`));
  }).catch(error => {
    console.error("Lumora Logistics failed to initialize its database", error);
    process.exitCode = 1;
  });
}

module.exports = app;

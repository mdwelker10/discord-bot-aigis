const express = require('express');
const routes = require('./endpoints');
const path = require('node:path');
const session = require('express-session');
const { createClient } = require('redis');
const { RedisStore } = require('connect-redis');
const config = require('../utils/config');

exports.startServer = async () => {

  //initialize express server
  const app = express();
  const port = config.get('WEB_SERVER_PORT');

  // Trust proxy for Cloudflare tunnel
  if (config.get('DEV') !== "1") {
    app.set('trust proxy', 1);
  }

  // Create Redis client for sessions
  const redisClient = createClient({
    url: config.get('REDIS_URL')
  });

  redisClient.on('error', (err) => {
    console.error('Redis Client Error:', err);
  });

  await redisClient.connect();
  console.info('Redis client connected for session storage');

  // Configure session with Redis store
  app.use(session({
    store: new RedisStore({ client: redisClient }),
    secret: config.get('SESSION_SECRET'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: config.get('DEV') === "1" ? false : true,
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 24, // 1 day
      sameSite: config.get('DEV') === "1" ? 'lax' : 'none',
      domain: config.get('DEV') === "1" ? undefined : config.get('COOKIE_DOMAIN')
    }
  }));

  app.use(express.static(path.join(__dirname, 'static')));

  //set up discord oauth
  app.get("/callback", async (req, res) => {
    const code = req.query.code;
    if (typeof code !== "string" || !code)
      return res.status(400).send("No valid code provided");

    try {
      const expectedState = req.session.oauthState;
      const stateExpiresAt = req.session.oauthStateExpiresAt;
      const state = req.query.state;
      if (typeof state !== "string" || typeof expectedState !== "string" || state !== expectedState || Date.now() > stateExpiresAt)
        return res.status(400).send("Invalid or expired login request. Please start login again.");
      delete req.session.oauthState;
      delete req.session.oauthStateExpiresAt;

      const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.get('OAUTH_CLIENT_ID'),
          client_secret: config.get('OAUTH_CLIENT_SECRET'),
          grant_type: "authorization_code",
          code,
          redirect_uri: config.get('REDIRECT_URI'),
          scope: "identify"
        }),
      });
      const tokenData = await tokenResponse.json();
      if (tokenData.error)
        return res.status(400).json(tokenData);

      const accessToken = tokenData.access_token;
      const tokenType = tokenData.token_type;

      const userResponse = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: `${tokenType} ${accessToken}` },
      });

      const returnTo = req.session.returnTo || "/";
      delete req.session.returnTo;

      const user = await userResponse.json();
      if (!userResponse.ok) {
        return res.status(502).send('Could not verify your Discord account. Please try again.');
      }

      req.session.user = user;
      console.info(`User ${user.username} authenticated via Discord OAuth.`);
      req.session.save(() => {
        res.redirect(returnTo);
      });
    } catch (err) {
      console.error(err);
      res.status(500).send("Something went wrong. Please try again.");
    }
  });

  app.use("/", routes);

  app.use((req, res) => {
    res.status(404).sendFile(path.join(__dirname, 'static', 'templates', '404.html'));
  });

  app.listen(port, "0.0.0.0", () => {
    console.info(`Express server listening on port ${port}`);
  });
};
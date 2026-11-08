const express = require('express');
const path = require('path');
const sanitize = require('sanitize-filename');
const config = require('../utils/config');
const { randomBytes } = require('crypto');

const router = express.Router();

function requireAuth(req, res, next) {
  if (!req.session.user) {
    req.session.returnTo = req.originalUrl;
    req.session.save((err) => {
      if (err) {
        console.error('Session save error:', err);
      }
      res.redirect("/login");
    });
    return;
  }
  next();
}

router.get('/login', (req, res, next) => {
  const state = randomBytes(32).toString('hex');
  req.session.oauthState = state;
  req.session.oauthStateExpiresAt = Date.now() + 10 * 60 * 1000;

  req.session.save((err) => {
    if (err) {
      console.error('Session save error:', err);
      return next(err)
    }
    res.redirect(`${config.get('LOGIN_URI')}&state=${state}`);
  });
});

router.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'static', 'templates', 'index.html'));
});

router.get("/me", (req, res) => {
  if (!req.session.user)
    return res.status(401).json({ error: "Not logged in" });
  res.json(req.session.user);
});

router.get("/downloads/:filename", requireAuth, (req, res) => {
  const safeFilename = sanitize(req.params.filename);
  console.info(`User ${req.session.user.username} is downloading file ${safeFilename}`);
  const filepath = path.resolve(config.get('DOWNLOAD_PATH'), safeFilename);
  res.sendFile(filepath, (err) => {
    if (err) {
      res.status(404).sendFile(path.join(__dirname, 'static', 'templates', '404.html'));
    }
  });
});

module.exports = router;
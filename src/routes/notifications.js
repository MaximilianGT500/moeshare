'use strict';

const express = require('express');
const { badRequest } = require('../lib/errors');
const { requireApi } = require('../middleware/auth');
const notifications = require('../services/notificationService');

const router = express.Router();
const signedIn = requireApi({ allowSetup: true });

router.get('/api/notifications', signedIn, async (req, res) => {
  res.json(await notifications.list(req.user.id, { before: req.query.before, limit: req.query.limit, language: req.language }));
});

router.get('/api/notifications/count', signedIn, async (req, res) => {
  res.json({ unread: await notifications.unread(req.user.id) });
});

router.post('/api/notifications/read', signedIn, async (req, res) => {
  const body = req.body || {};
  if (body.all !== true && !Array.isArray(body.ids)) throw badRequest('Ungültige Anfrage.');
  res.json({ unread: await notifications.read(req.user.id, body.all === true ? null : body.ids) });
});

router.delete('/api/notifications', signedIn, async (req, res) => {
  res.json({ unread: await notifications.remove(req.user.id) });
});

router.delete('/api/notifications/:id', signedIn, async (req, res) => {
  res.json({ unread: await notifications.remove(req.user.id, req.params.id) });
});

module.exports = router;

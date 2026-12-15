// Thoughts and their layers (spec 8.1, 8.3). Mounted at /api by app.js.
// Routes: /thoughts (GET, POST), /thoughts/:id (GET, PATCH, DELETE), /thoughts/:id/layers (POST),
//         /layers/:id (PATCH, DELETE).
import { Router } from 'express';
import { nowIso, transaction } from '../db.js';
import { logEvent, undoEvent } from '../events.js';
import * as v from '../validate.js';

const toLayer = (row) => ({
  id: row.id,
  thoughtId: row.thought_id,
  depth: row.depth,
  title: row.title,
  details: row.details,
  symbol: row.symbol,
  isInsight: row.is_insight === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toThought = (row) => ({
  id: row.id,
  name: row.name,
  symbol: row.symbol,
  coreReached: row.core_reached === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const isExplored = (layer) => Boolean(layer.title.trim() || layer.details.trim());

function withSummary(thought, layers) {
  const layerSymbols = {};
  for (const layer of layers) if (layer.symbol) layerSymbols[layer.symbol] = (layerSymbols[layer.symbol] ?? 0) + 1;
  return {
    ...thought,
    layerSymbols,
    layerCount: layers.length,
    insightCount: layers.filter((layer) => layer.isInsight).length,
    exploredCount: layers.filter(isExplored).length,
  };
}

// URL ids that aren't whole numbers can't match a row, so they read as "not found".
const idParam = (value) => (/^\d+$/.test(value) ? Number(value) : -1);

export function thoughtsRouter(db) {
  const router = Router();

  const thoughtRow = (id) => db.prepare('SELECT * FROM thoughts WHERE id = ?').get(id);
  const layerRows = (thoughtId) => db.prepare('SELECT * FROM layers WHERE thought_id = ? ORDER BY depth').all(thoughtId);
  const fullThought = (id) => ({ ...toThought(thoughtRow(id)), layers: layerRows(id).map(toLayer) });

  const touch = (thoughtId, at) => db.prepare('UPDATE thoughts SET updated_at = ? WHERE id = ?').run(at, thoughtId);

  // A thought sits under its first layer's symbol, when that layer has one.
  function followFirstLayer(thoughtId) {
    const first = db.prepare('SELECT symbol FROM layers WHERE thought_id = ? AND depth = 1').get(thoughtId);
    if (first?.symbol) db.prepare('UPDATE thoughts SET symbol = ? WHERE id = ?').run(first.symbol, thoughtId);
  }

  function insertLayer(thoughtId, depth, { title = '', details = '', symbol = null }, at) {
    const result = db
      .prepare('INSERT INTO layers (thought_id, depth, title, details, symbol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(thoughtId, depth, title, details, symbol, at, at);
    const id = Number(result.lastInsertRowid);
    logEvent(db, 'layer_added', id, 1, at);
    return id;
  }

  // prefix names the layer in messages when several are sent at once ("Layer 2 title ...").
  const readLayerFields = (body, prefix) => ({
    title: v.text(body, 'title', { label: prefix ? `${prefix} title` : 'Title', max: 200 }),
    details: v.text(body, 'details', { label: prefix ? `${prefix} details` : 'Details', max: 20000, trim: false }),
    symbol: v.symbol(body),
  });

  router.get('/thoughts', (req, res) => {
    const layersByThought = new Map();
    for (const row of db.prepare('SELECT * FROM layers ORDER BY depth').all()) {
      if (!layersByThought.has(row.thought_id)) layersByThought.set(row.thought_id, []);
      layersByThought.get(row.thought_id).push(toLayer(row));
    }
    const rows = db.prepare('SELECT * FROM thoughts ORDER BY updated_at DESC, id DESC').all();
    res.json(rows.map((row) => withSummary(toThought(row), layersByThought.get(row.id) ?? [])));
  });

  router.post('/thoughts', (req, res) => {
    const name = v.text(req.body, 'name', { label: 'Name', required: true, max: 120 });
    const rawLayers = req.body?.layers ?? [];
    if (!Array.isArray(rawLayers) || rawLayers.length > 50 || rawLayers.some((l) => l === null || typeof l !== 'object')) {
      throw new v.HttpError(400, 'layers must be a list of up to 50 layers.');
    }
    const layers = rawLayers.map((layer, i) => readLayerFields(layer, `Layer ${i + 1}`));
    const symbol = v.symbol(req.body) ?? layers[0]?.symbol ?? null;

    const id = transaction(db, () => {
      const at = nowIso();
      const result = db
        .prepare('INSERT INTO thoughts (name, symbol, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .run(name, symbol, at, at);
      const thoughtId = Number(result.lastInsertRowid);
      logEvent(db, 'thought_created', thoughtId, 1, at);
      layers.forEach((layer, i) => insertLayer(thoughtId, i + 1, layer, at));
      return thoughtId;
    });
    res.status(201).json(fullThought(id));
  });

  router.get('/thoughts/:id', (req, res) => {
    const id = idParam(req.params.id);
    v.found(thoughtRow(id), 'Thought');
    res.json(fullThought(id));
  });

  router.patch('/thoughts/:id', (req, res) => {
    const id = idParam(req.params.id);
    v.found(thoughtRow(id), 'Thought');
    const name = v.text(req.body, 'name', { label: 'Name', allowEmpty: false, max: 120 });
    const symbol = v.symbol(req.body);
    const coreReached = v.boolean(req.body, 'coreReached', { label: 'coreReached' });

    transaction(db, () => {
      const at = nowIso();
      if (name !== undefined) db.prepare('UPDATE thoughts SET name = ? WHERE id = ?').run(name, id);
      if (symbol !== undefined) db.prepare('UPDATE thoughts SET symbol = ? WHERE id = ?').run(symbol, id);
      if (coreReached !== undefined && coreReached !== (thoughtRow(id).core_reached === 1)) {
        db.prepare('UPDATE thoughts SET core_reached = ? WHERE id = ?').run(coreReached ? 1 : 0, id);
        if (coreReached) logEvent(db, 'core_reached', id, 1, at);
        else undoEvent(db, 'core_reached', id);
      }
      touch(id, at);
    });
    res.json(fullThought(id));
  });

  router.delete('/thoughts/:id', (req, res) => {
    const id = idParam(req.params.id);
    v.found(thoughtRow(id), 'Thought');
    db.prepare('DELETE FROM thoughts WHERE id = ?').run(id); // layers go with it (ON DELETE CASCADE)
    res.status(204).end();
  });

  router.post('/thoughts/:id/layers', (req, res) => {
    const thoughtId = idParam(req.params.id);
    v.found(thoughtRow(thoughtId), 'Thought');
    const fields = readLayerFields(req.body);

    const layerId = transaction(db, () => {
      const at = nowIso();
      const { depth } = db.prepare('SELECT COALESCE(MAX(depth), 0) + 1 AS depth FROM layers WHERE thought_id = ?').get(thoughtId);
      const id = insertLayer(thoughtId, depth, fields, at);
      if (depth === 1) followFirstLayer(thoughtId);
      touch(thoughtId, at);
      return id;
    });
    res.status(201).json(toLayer(db.prepare('SELECT * FROM layers WHERE id = ?').get(layerId)));
  });

  router.patch('/layers/:id', (req, res) => {
    const id = idParam(req.params.id);
    const layer = v.found(db.prepare('SELECT * FROM layers WHERE id = ?').get(id), 'Layer');
    const { title, details, symbol } = readLayerFields(req.body);
    const isInsight = v.boolean(req.body, 'isInsight', { label: 'isInsight' });

    transaction(db, () => {
      const at = nowIso();
      if (title !== undefined) db.prepare('UPDATE layers SET title = ? WHERE id = ?').run(title, id);
      if (details !== undefined) db.prepare('UPDATE layers SET details = ? WHERE id = ?').run(details, id);
      if (symbol !== undefined) {
        db.prepare('UPDATE layers SET symbol = ? WHERE id = ?').run(symbol, id);
        if (layer.depth === 1) followFirstLayer(layer.thought_id);
      }
      if (isInsight !== undefined && isInsight !== (layer.is_insight === 1)) {
        db.prepare('UPDATE layers SET is_insight = ? WHERE id = ?').run(isInsight ? 1 : 0, id);
        if (isInsight) logEvent(db, 'insight_marked', id, 1, at);
        else undoEvent(db, 'insight_marked', id);
      }
      db.prepare('UPDATE layers SET updated_at = ? WHERE id = ?').run(at, id);
      touch(layer.thought_id, at);
    });
    res.json(toLayer(db.prepare('SELECT * FROM layers WHERE id = ?').get(id)));
  });

  router.delete('/layers/:id', (req, res) => {
    const id = idParam(req.params.id);
    const layer = v.found(db.prepare('SELECT * FROM layers WHERE id = ?').get(id), 'Layer');

    transaction(db, () => {
      db.prepare('DELETE FROM layers WHERE id = ?').run(id);
      db.prepare("DELETE FROM events WHERE kind IN ('layer_added', 'insight_marked') AND ref_id = ?").run(id);
      // One row at a time, shallowest first, so UNIQUE (thought_id, depth) never breaks.
      const deeper = db.prepare('SELECT id FROM layers WHERE thought_id = ? AND depth > ? ORDER BY depth').all(layer.thought_id, layer.depth);
      for (const { id: deeperId } of deeper) db.prepare('UPDATE layers SET depth = depth - 1 WHERE id = ?').run(deeperId);
      if (layer.depth === 1) followFirstLayer(layer.thought_id);
      touch(layer.thought_id, nowIso());
    });
    res.status(204).end();
  });

  return router;
}

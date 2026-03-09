import express from 'express';
import { createServer as createViteServer } from 'vite';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local', override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database('lights.db');

// Initialize DB
db.exec(`
  CREATE TABLE IF NOT EXISTS lights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location TEXT NOT NULL,
    status TEXT DEFAULT 'OFF',
    energy_usage REAL DEFAULT 0,
    lat REAL DEFAULT 0,
    lng REAL DEFAULT 0,
    fault_count INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    light_id INTEGER,
    turn_on_time TEXT NOT NULL,
    turn_off_time TEXT NOT NULL,
    is_active BOOLEAN DEFAULT 1,
    FOREIGN KEY(light_id) REFERENCES lights(id)
  );

  CREATE TABLE IF NOT EXISTS energy_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    light_id INTEGER,
    energy_usage REAL,
    recorded_at TEXT DEFAULT (datetime('now'))
  );
`);

// Seed data if empty
const count = db.prepare('SELECT COUNT(*) as count FROM lights').get() as { count: number };
if (count.count === 0) {
  const insertLight = db.prepare('INSERT INTO lights (name, location, status, energy_usage, lat, lng, fault_count) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insertSchedule = db.prepare('INSERT INTO schedules (light_id, turn_on_time, turn_off_time) VALUES (?, ?, ?)');
  
  const l1 = insertLight.run('Street Light 1', 'Main Street', 'ON', 12.5, 40.7128, -74.0060, 0);
  const l2 = insertLight.run('Street Light 2', 'Oak Avenue', 'OFF', 8.2, 40.7141, -74.0070, 1);
  const l3 = insertLight.run('Street Light 3', 'Pine Road', 'ON', 15.1, 40.7120, -74.0045, 0);
  const l4 = insertLight.run('Street Light 4', 'Maple Drive', 'OFF', 5.0, 40.7108, -74.0055, 3);

  insertSchedule.run(l1.lastInsertRowid, '18:00', '06:00');
  insertSchedule.run(l2.lastInsertRowid, '18:30', '06:30');
  insertSchedule.run(l3.lastInsertRowid, '18:00', '06:00');
  insertSchedule.run(l4.lastInsertRowid, '19:00', '07:00');
}

async function startServer() {
  const app = express();
  const PORT = 4200;

  app.use(express.json());

  // API Routes
  app.get('/api/lights', (req, res) => {
    const lights = db.prepare(`
      SELECT l.*, s.turn_on_time, s.turn_off_time, s.is_active as schedule_active
      FROM lights l
      LEFT JOIN schedules s ON l.id = s.light_id
    `).all();
    res.json(lights);
  });

  app.post('/api/lights', (req, res) => {
    const { name, location, status, lat, lng } = req.body;
    if (!name || !location) {
      return res.status(400).json({ error: 'Name and location are required' });
    }
    const insertLight = db.prepare('INSERT INTO lights (name, location, status, energy_usage, lat, lng, fault_count) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const result = insertLight.run(name, location, status || 'OFF', 0, lat || 0, lng || 0, 0);
    res.json({ success: true, id: result.lastInsertRowid });
  });

  app.put('/api/lights/:id', (req, res) => {
    const { id } = req.params;
    const { name, location, lat, lng } = req.body;
    if (!name || !location) {
      return res.status(400).json({ error: 'Name and location are required' });
    }
    db.prepare('UPDATE lights SET name = ?, location = ?, lat = ?, lng = ? WHERE id = ?').run(name, location, lat || 0, lng || 0, id);
    res.json({ success: true });
  });

  app.post('/api/lights/:id/toggle', (req, res) => {
    const { id } = req.params;
    const light = db.prepare('SELECT status, energy_usage FROM lights WHERE id = ?').get(id) as { status: string, energy_usage: number };
    if (!light) return res.status(404).json({ error: 'Light not found' });
    
    const newStatus = light.status === 'ON' ? 'OFF' : 'ON';
    // Simulate varying energy use
    const newEnergy = newStatus === 'ON' ? parseFloat((Math.random() * 10 + 5).toFixed(1)) : 0;
    db.prepare('UPDATE lights SET status = ?, energy_usage = ? WHERE id = ?').run(newStatus, newEnergy, id);
    // Log energy reading
    db.prepare("INSERT INTO energy_log (light_id, energy_usage) VALUES (?, ?)").run(id, newEnergy);
    res.json({ success: true, status: newStatus });
  });

  // AI Anomaly Detection endpoint
  app.get('/api/ai/anomalies', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

    const lights = db.prepare(`
      SELECT l.*, s.turn_on_time, s.turn_off_time, s.is_active
      FROM lights l LEFT JOIN schedules s ON l.id = s.light_id
    `).all() as any[];

    const contextData = lights.map(l => ({
      id: l.id, name: l.name, location: l.location,
      status: l.status, energy_usage: l.energy_usage,
      fault_count: l.fault_count, schedule: { on: l.turn_on_time, off: l.turn_off_time, active: l.is_active }
    }));

    const prompt = `You are an IoT street light management AI.
Analyze the following street light data and provide:
1. Anomaly detection: identify lights that have high fault counts, abnormal energy usage, or inconsistencies
2. Predictive maintenance: flag which lights are likely to fail soon
3. Energy optimization tip: suggest one energy-saving improvement

Return a JSON response with this exact structure:
{
  "anomalies": [{"light_id": number, "light_name": string, "severity": "low|medium|high", "issue": string, "recommendation": string}],
  "energy_tip": string,
  "summary": string
}

Street light data:
${JSON.stringify(contextData, null, 2)}`;

    try {
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model: 'gemini-1.5-flash',
        contents: prompt
      });
      const text = result.text || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return res.json({ anomalies: [], energy_tip: text, summary: text });
      res.json(JSON.parse(jsonMatch[0]));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // AI Predictive Schedule endpoint
  app.post('/api/ai/predict-schedule', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: 'GEMINI_API_KEY not configured' });

    const { lightId } = req.body;
    const light = db.prepare(`
      SELECT l.*, s.turn_on_time, s.turn_off_time
      FROM lights l LEFT JOIN schedules s ON l.id = s.light_id
      WHERE l.id = ?
    `).get(lightId) as any;

    if (!light) return res.status(404).json({ error: 'Light not found' });

    const logs = db.prepare('SELECT energy_usage, recorded_at FROM energy_log WHERE light_id = ? ORDER BY recorded_at DESC LIMIT 20').all(lightId);

    const prompt = `You are a smart IoT energy scheduler.
Given a street light sensor in location "${light.location}" with current schedule ON=${light.turn_on_time} OFF=${light.turn_off_time}, and these historical energy readings:
${JSON.stringify(logs)}

Suggest an optimized ON/OFF schedule to minimize energy waste while ensuring the street remains lit during peak pedestrian hours.
Return ONLY valid JSON:
{"suggested_on": "HH:MM", "suggested_off": "HH:MM", "reasoning": string}`;

    try {
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model: 'gemini-1.5-flash',
        contents: prompt
      });
      const text = result.text || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return res.json({ error: 'Could not parse AI response', raw: text });
      res.json(JSON.parse(jsonMatch[0]));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Energy history endpoint
  app.get('/api/lights/:id/energy-history', (req, res) => {
    const { id } = req.params;
    const logs = db.prepare('SELECT energy_usage, recorded_at FROM energy_log WHERE light_id = ? ORDER BY recorded_at DESC LIMIT 24').all(id);
    res.json(logs.reverse());
  });

  app.put('/api/lights/:id/schedule', (req, res) => {
    const { id } = req.params;
    const { turn_on_time, turn_off_time, is_active } = req.body;
    
    const schedule = db.prepare('SELECT id FROM schedules WHERE light_id = ?').get(id);
    if (schedule) {
      db.prepare('UPDATE schedules SET turn_on_time = ?, turn_off_time = ?, is_active = ? WHERE light_id = ?').run(turn_on_time, turn_off_time, is_active ? 1 : 0, id);
    } else {
      db.prepare('INSERT INTO schedules (light_id, turn_on_time, turn_off_time, is_active) VALUES (?, ?, ?, ?)').run(id, turn_on_time, turn_off_time, is_active ? 1 : 0);
    }
    res.json({ success: true });
  });

  app.get('/api/stats', (req, res) => {
    const total = db.prepare('SELECT COUNT(*) as count FROM lights').get() as { count: number };
    const active = db.prepare("SELECT COUNT(*) as count FROM lights WHERE status = 'ON'").get() as { count: number };
    const energy = db.prepare('SELECT SUM(energy_usage) as total FROM lights').get() as { total: number };
    
    res.json({
      total: total.count,
      active: active.count,
      inactive: total.count - active.count,
      totalEnergy: energy.total || 0
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();

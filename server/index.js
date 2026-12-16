import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const db = openDatabase();
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = async (req) => {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 65536) throw Object.assign(new Error('Request body is too large (64 KB limit).'), { status: 413 });
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
};
const slugify = (value) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const TYPES = new Set(['UUID', 'TEXT', 'VARCHAR', 'INTEGER', 'BIGINT', 'DECIMAL', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'JSON', 'JSONB']);
const sqlType = (type) => ({ UUID: 'TEXT', VARCHAR: 'TEXT', BIGINT: 'INTEGER', DECIMAL: 'REAL', BOOLEAN: 'INTEGER', DATE: 'TEXT', TIMESTAMP: 'TEXT', JSON: 'TEXT', JSONB: 'TEXT' })[type] || type;
const quote = (identifier) => `"${identifier.replaceAll('"', '""')}"`;
const projectBySlug = (slug) => db.prepare('SELECT id,slug FROM projects WHERE slug = ?').get(slug);
const tableByName = (projectId, name) => db.prepare('SELECT * FROM project_tables WHERE project_id = ? AND name = ?').get(projectId, name);
function validateColumns(columns) {
  if (!Array.isArray(columns) || columns.length < 1 || columns.length > 40) return 'A table needs between 1 and 40 user-defined columns.';
  const names = new Set(['id', '_created_at', '_updated_at']);
  for (const col of columns) {
    if (!col || typeof col.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(col.name)) return 'Column names must start with a letter and contain only letters, numbers, and underscores (up to 40 characters).';
    const key = col.name.toLowerCase();
    if (names.has(key)) return `Column name “${col.name}” is reserved or duplicated.`;
    names.add(key);
    if (!TYPES.has(String(col.type || '').toUpperCase())) return `Unsupported type for column “${col.name}”.`;
  }
  return null;
}
function columnValue(value, type, name) {
  if (value === null) return null;
  if (['TEXT', 'VARCHAR', 'UUID', 'DATE', 'TIMESTAMP'].includes(type)) {
    if (typeof value !== 'string') throw new Error(`Column “${name}” expects a string.`);
    return value;
  }
  if (['INTEGER', 'BIGINT'].includes(type)) {
    if (!Number.isSafeInteger(value)) throw new Error(`Column “${name}” expects a safe integer.`);
    return value;
  }
  if (type === 'DECIMAL') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Column “${name}” expects a number.`);
    return value;
  }
  if (type === 'BOOLEAN') {
    if (typeof value !== 'boolean') throw new Error(`Column “${name}” expects true or false.`);
    return value ? 1 : 0;
  }
  if (['JSON', 'JSONB'].includes(type)) {
    try { return JSON.stringify(value); } catch { throw new Error(`Column “${name}” must be JSON-compatible.`); }
  }
}

const server = createServer(async (req, res) => {
  const origin = process.env.CORS_ORIGIN || 'http://localhost:8787';
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/health' && req.method === 'GET') {
      db.prepare('SELECT 1').get();
      return json(res, 200, { status: 'ok', service: 'STUCKNET BASE API', version: '0.1.0', database: 'connected', timestamp: new Date().toISOString() });
    }
    if (url.pathname === '/api/overview' && req.method === 'GET') {
      const projects = db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
      const tableRows = db.prepare('SELECT physical_name FROM project_tables').all();
      const records = tableRows.reduce((sum, row) => sum + db.prepare(`SELECT COUNT(*) AS count FROM ${quote(row.physical_name)}`).get().count, 0);
      const migration = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version;
      return json(res, 200, { projects, tables: tableRows.length, records, storedFiles: null, requests: null, database: 'SQLite', migrationVersion: migration });
    }
    if (url.pathname === '/api/projects' && req.method === 'GET') {
      return json(res, 200, { data: db.prepare('SELECT id,name,slug,description,created_at AS createdAt FROM projects ORDER BY created_at DESC').all() });
    }
    if (url.pathname === '/api/projects' && req.method === 'POST') {
      const body = await readBody(req);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
      if (!name || name.length > 80) return json(res, 400, { error: 'Project name is required and must be 80 characters or fewer.' });
      const base = slugify(name);
      if (!base) return json(res, 400, { error: 'Project name must include a letter or number.' });
      let slug = base, suffix = 2;
      while (db.prepare('SELECT 1 FROM projects WHERE slug = ?').get(slug)) slug = `${base.slice(0, 55)}-${suffix++}`;
      const project = { id: randomUUID(), name, slug, description };
      db.prepare('INSERT INTO projects(id,name,slug,description) VALUES(?,?,?,?)').run(project.id, project.name, project.slug, project.description);
      return json(res, 201, { data: project });
    }
    const tableCollection = url.pathname.match(/^\/api\/projects\/([^/]+)\/tables$/);
    if (tableCollection) {
      const project = projectBySlug(decodeURIComponent(tableCollection[1]));
      if (!project) return json(res, 404, { error: 'Project not found.' });
      if (req.method === 'GET') {
        const tables = db.prepare('SELECT id,name,columns_json AS columnsJson,created_at AS createdAt FROM project_tables WHERE project_id = ? ORDER BY name').all(project.id).map((row) => ({ id: row.id, name: row.name, columns: JSON.parse(row.columnsJson), createdAt: row.createdAt }));
        return json(res, 200, { data: tables });
      }
      if (req.method === 'POST') {
        const body = await readBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!/^[a-zA-Z][a-zA-Z0-9_]{0,59}$/.test(name)) return json(res, 400, { error: 'Table names must start with a letter and contain only letters, numbers, or underscores (up to 60 characters).' });
        const problem = validateColumns(body.columns);
        if (problem) return json(res, 400, { error: problem });
        if (tableByName(project.id, name)) return json(res, 409, { error: 'A table with this name already exists in the project.' });
        const tableId = randomUUID();
        const physicalName = `data_${tableId.replaceAll('-', '')}`;
        const columns = body.columns.map((c) => ({ name: c.name, type: String(c.type).toUpperCase(), nullable: c.nullable !== false }));
        const definitions = ['"id" TEXT PRIMARY KEY', ...columns.map((c) => `${quote(c.name)} ${sqlType(c.type)}${c.nullable ? '' : ' NOT NULL'}`), '"_created_at" TEXT NOT NULL DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\'))', '"_updated_at" TEXT NOT NULL DEFAULT (strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\'))'];
        try {
          db.exec(`CREATE TABLE ${quote(physicalName)} (${definitions.join(', ')})`);
          db.prepare('INSERT INTO project_tables(id,project_id,name,physical_name,columns_json) VALUES(?,?,?,?,?)').run(tableId, project.id, name, physicalName, JSON.stringify(columns));
        } catch (error) { return json(res, 409, { error: 'Could not create table. Check for a duplicate table name.' }); }
        return json(res, 201, { data: { id: tableId, name, columns } });
      }
    }
    const recordCollection = url.pathname.match(/^\/api\/projects\/([^/]+)\/tables\/([^/]+)\/records$/);
    const oneRecord = url.pathname.match(/^\/api\/projects\/([^/]+)\/tables\/([^/]+)\/records\/([^/]+)$/);
    if (recordCollection || oneRecord) {
      const match = recordCollection || oneRecord;
      const project = projectBySlug(decodeURIComponent(match[1]));
      if (!project) return json(res, 404, { error: 'Project not found.' });
      const table = tableByName(project.id, decodeURIComponent(match[2]));
      if (!table) return json(res, 404, { error: 'Table not found in this project.' });
      const columns = JSON.parse(table.columns_json);
      const physical = quote(table.physical_name);
      const decodeRow = (row) => {
        if (!row) return row;
        for (const col of columns) if (['JSON', 'JSONB'].includes(col.type) && row[col.name] != null) { try { row[col.name] = JSON.parse(row[col.name]); } catch {} }
        for (const col of columns) if (col.type === 'BOOLEAN' && row[col.name] != null) row[col.name] = Boolean(row[col.name]);
        return row;
      };
      if (recordCollection && req.method === 'GET') {
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 50));
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
        const rows = db.prepare(`SELECT * FROM ${physical} ORDER BY "_created_at" DESC LIMIT ? OFFSET ?`).all(limit, offset).map(decodeRow);
        const total = db.prepare(`SELECT COUNT(*) AS count FROM ${physical}`).get().count;
        return json(res, 200, { data: rows, pagination: { limit, offset, total } });
      }
      if (recordCollection && req.method === 'POST') {
        const body = await readBody(req);
        if (!body || Array.isArray(body) || typeof body !== 'object') return json(res, 400, { error: 'Record body must be a JSON object.' });
        const allowed = new Map(columns.map((c) => [c.name, c]));
        const keys = Object.keys(body);
        if (!keys.length || keys.some((key) => !allowed.has(key))) return json(res, 400, { error: 'Provide at least one value using a defined column name.' });
        try {
          const values = keys.map((key) => columnValue(body[key], allowed.get(key).type, key));
          const placeholders = keys.map(() => '?').join(', ');
          const result = db.prepare(`INSERT INTO ${physical} ("id", ${keys.map(quote).join(', ')}) VALUES (?, ${placeholders}) RETURNING *`).get(randomUUID(), ...values);
          return json(res, 201, { data: decodeRow(result) });
        } catch (error) { return json(res, 400, { error: error.message || 'Record validation failed.' }); }
      }
      if (oneRecord && req.method === 'GET') {
        const row = db.prepare(`SELECT * FROM ${physical} WHERE id = ?`).get(decodeURIComponent(oneRecord[3]));
        return row ? json(res, 200, { data: decodeRow(row) }) : json(res, 404, { error: 'Record not found.' });
      }
      if (oneRecord && req.method === 'PATCH') {
        const body = await readBody(req);
        const allowed = new Map(columns.map((c) => [c.name, c]));
        const keys = Object.keys(body || {});
        if (!keys.length || keys.some((key) => !allowed.has(key))) return json(res, 400, { error: 'Provide values using defined column names.' });
        try {
          const values = keys.map((key) => columnValue(body[key], allowed.get(key).type, key));
          const row = db.prepare(`UPDATE ${physical} SET ${keys.map((key) => `${quote(key)} = ?`).join(', ')}, "_updated_at" = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? RETURNING *`).get(...values, decodeURIComponent(oneRecord[3]));
          return row ? json(res, 200, { data: decodeRow(row) }) : json(res, 404, { error: 'Record not found.' });
        } catch (error) { return json(res, 400, { error: error.message || 'Record validation failed.' }); }
      }
      if (oneRecord && req.method === 'DELETE') {
        const result = db.prepare(`DELETE FROM ${physical} WHERE id = ?`).run(decodeURIComponent(oneRecord[3]));
        return result.changes ? json(res, 200, { deleted: true }) : json(res, 404, { error: 'Record not found.' });
      }
      return json(res, 405, { error: 'Method not allowed for this route.' });
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'API route not found.' });

    const requested = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = normalize(join(root, 'web', requested));
    if (!file.startsWith(join(root, 'web'))) return json(res, 403, { error: 'Forbidden.' });
    try {
      const contents = await readFile(file);
      res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
      return res.end(contents);
    } catch { return json(res, 404, { error: 'Not found.' }); }
  } catch (error) {
    return json(res, error.status || 500, { error: error.status ? error.message : 'Internal server error.' });
  }
});

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => console.log(`STUCKNET BASE listening at http://${host}:${port}`));

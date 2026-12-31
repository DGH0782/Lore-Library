import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ENTRY = path.join(SERVER_DIR, 'dist', 'index.js');
const DB_FILE = 'lore-archive.sqlite';

const GLOBAL_MCP_TOOLS = ['list_projects', 'get_project_brief'];
const SCOPED_MCP_TOOLS = [
  'list_projects',
  'get_project_brief',
  'search_lore',
  'get_entry',
  'list_lore_categories',
  'get_terminology',
];
const SCOPED_MCP_TOOLS_WITHOUT_TERMINOLOGY = SCOPED_MCP_TOOLS.filter((name) => name !== 'get_terminology');

const LEGACY_DDL = `
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  status TEXT NOT NULL DEFAULT 'draft',
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS terminology (
  id TEXT PRIMARY KEY,
  term TEXT NOT NULL UNIQUE,
  definition TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  related_entry_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS entry_links (
  source_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  relation TEXT NOT NULL DEFAULT 'related',
  PRIMARY KEY(source_id, target_id, relation)
);
CREATE TABLE IF NOT EXISTS module_settings (
  module_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

const LEGACY = {
  entries: [
    {
      id: 'LORE-OLD1',
      title: 'The Sunken Gate',
      category: 'locations',
      status: 'published',
      summary: 'A gate beneath the sea.',
      content: 'The gate was built long ago.',
      tags: '["legacy","water"]',
      created_at: '2025-01-02T03:04:05.000Z',
      updated_at: '2025-02-03T04:05:06.000Z',
    },
    {
      id: 'LORE-OLD2',
      title: 'The Tide Wardens',
      category: 'factions',
      status: 'draft',
      summary: 'Keepers of the gate.',
      content: 'They watch the tides.',
      tags: '["legacy"]',
      created_at: '2025-01-05T06:07:08.000Z',
      updated_at: '2025-02-06T07:08:09.000Z',
    },
  ],
  links: [{ source_id: 'LORE-OLD1', target_id: 'LORE-OLD2', relation: 'references' }],
  revisions: [
    {
      id: 1,
      entry_id: 'LORE-OLD1',
      snapshot: JSON.stringify({
        id: 'LORE-OLD1',
        title: 'The Sunken Gate',
        category: 'locations',
        status: 'draft',
        summary: 'old summary',
        content: 'old content',
        tags: '["legacy"]',
        created_at: '2025-01-02T03:04:05.000Z',
        updated_at: '2025-01-03T00:00:00.000Z',
      }),
      created_at: '2025-01-03T00:00:00.000Z',
    },
    {
      id: 2,
      entry_id: 'LORE-ORPHAN',
      snapshot: '{"id":"LORE-ORPHAN","title":"Removed Entry"}',
      created_at: '2025-01-04T00:00:00.000Z',
    },
  ],
  terminology: {
    id: 'TERM-OLD1',
    term: 'Veil',
    definition: 'A boundary between worlds.',
    aliases: '["The Veil"]',
    related_entry_ids: '["LORE-OLD1"]',
    created_at: '2025-01-07T08:09:10.000Z',
    updated_at: '2025-01-08T09:10:11.000Z',
  },
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function projectRoute(projectId, suffix = '') {
  return `/api/projects/${encodeURIComponent(projectId)}${suffix}`;
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function startServer(dataDir) {
  const port = await getFreePort();
  const child = spawn(process.execPath, [DIST_ENTRY], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      MCP_ENABLED: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let exited = false;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  child.once('exit', () => {
    exited = true;
  });

  const base = `http://127.0.0.1:${port}`;
  const logs = () => `stdout:\n${stdout}\nstderr:\n${stderr}`;
  const deadline = Date.now() + 25_000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (exited) throw new Error(`server exited before becoming healthy\n${logs()}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) {
        healthy = true;
        break;
      }
    } catch {
      // server not accepting connections yet
    }
    await delay(100);
  }
  if (!healthy) {
    child.kill();
    throw new Error(`server did not become healthy at ${base}\n${logs()}`);
  }

  async function stop() {
    if (exited) return;
    const done = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await Promise.race([done, delay(3000)]);
    if (!exited) {
      child.kill('SIGKILL');
      await Promise.race([done, delay(2000)]);
    }
  }

  return { base, port, stop, logs };
}

async function http(base, method, route, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const response = await fetch(base + route, init);
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    // non-JSON bodies are returned through text
  }
  return { status: response.status, headers: response.headers, text, json };
}

function expectStatus(response, expected, label) {
  assert.equal(
    response.status,
    expected,
    `${label}: expected HTTP ${expected}, got ${response.status}; body: ${response.text}`
  );
  return response;
}

async function api(base, method, route, { body, expect } = {}) {
  const response = await http(base, method, route, body);
  if (expect !== undefined) expectStatus(response, expect, `${method} ${route}`);
  return response;
}

function assertProjectShape(project, label) {
  assert.deepEqual(
    Object.keys(project).sort(),
    ['brief', 'created_at', 'id', 'name', 'updated_at'],
    `${label}: project response keys`
  );
  assert.equal(typeof project.id, 'string');
  assert.ok(project.id.length > 0, `${label}: project id`);
  assert.equal(typeof project.name, 'string');
  assert.equal(typeof project.brief, 'string');
  for (const key of ['created_at', 'updated_at']) {
    assert.equal(typeof project[key], 'string', `${label}.${key}`);
    assert.ok(!Number.isNaN(Date.parse(project[key])), `${label}.${key} should be an ISO timestamp`);
  }
}

async function createProject(base, name, brief = '') {
  const response = await api(base, 'POST', '/api/projects', { body: { name, brief }, expect: 201 });
  assertProjectShape(response.json, `created project ${name}`);
  assert.equal(response.json.name, name);
  assert.equal(response.json.brief, brief);
  return response.json;
}

async function createEntry(base, projectId, entry) {
  const response = await api(base, 'POST', projectRoute(projectId, '/entries'), {
    body: entry,
    expect: 201,
  });
  assert.equal(response.json.id, entry.id, 'POST entry should echo the entry id');
  return response.json.id;
}

async function createTerm(base, projectId, term) {
  const response = await api(base, 'POST', projectRoute(projectId, '/terminology'), {
    body: term,
    expect: 201,
  });
  assert.equal(typeof response.json.id, 'string', 'POST terminology should return an id');
  return response.json.id;
}

function moduleEntries(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.modules)) return value.modules;
  assert.fail(`Expected a module list, got ${JSON.stringify(value)}`);
}

function moduleEnabled(value, moduleId) {
  const modules = moduleEntries(value);
  const found = modules.find((entry) => (entry.id ?? entry.module_id) === moduleId);
  assert.ok(found, `module '${moduleId}' should be listed`);
  return found.enabled;
}

function parsedJsonList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  }
  assert.fail(`Expected a JSON array, got ${JSON.stringify(value)}`);
}

class RpcError extends Error {
  constructor(message) {
    const error = message?.error ?? message;
    super(`MCP JSON-RPC error ${error?.code ?? '?'}: ${error?.message ?? JSON.stringify(error)}`);
    this.code = error?.code;
    this.data = error?.data;
  }
}

function parseSseMessages(text) {
  const messages = [];
  let dataLines = [];
  const flush = () => {
    if (!dataLines.length) return;
    try {
      messages.push(JSON.parse(dataLines.join('\n')));
    } catch {
      // ignore non-JSON SSE events
    }
    dataLines = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    else if (line.trim() === '') flush();
  }
  flush();
  return messages;
}

async function createMcpClient(base, endpoint) {
  let sessionId;
  let protocolVersion;
  let nextId = 1;

  async function post(payload) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    if (protocolVersion) headers['mcp-protocol-version'] = protocolVersion;
    const response = await fetch(base + endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const headerSession = response.headers.get('mcp-session-id');
    if (headerSession) sessionId = headerSession;
    const text = await response.text();
    const contentType = response.headers.get('content-type') ?? '';
    let messages = [];
    if (contentType.includes('text/event-stream')) {
      messages = parseSseMessages(text);
    } else if (text.trim()) {
      try {
        messages = [JSON.parse(text)];
      } catch {
        throw new Error(`Unparseable MCP response (HTTP ${response.status}): ${text}`);
      }
    }
    return { response, messages, text };
  }

  let initialized;
  for (const version of ['2025-03-26', '2024-11-05']) {
    const { response, messages } = await post({
      jsonrpc: '2.0',
      id: nextId++,
      method: 'initialize',
      params: {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: 'lore-foundation-tests', version: '0.1.0' },
      },
    });
    const message = messages.find((item) => item.id !== undefined) ?? messages[0];
    if (!message) throw new Error(`MCP initialize returned no message (HTTP ${response.status})`);
    if (!message.error) {
      initialized = message;
      break;
    }
  }
  if (!initialized) throw new Error('MCP initialize failed for every supported protocol version');
  protocolVersion = initialized.result?.protocolVersion ?? '2024-11-05';

  const notification = await post({
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  if (notification.response.status >= 400) {
    throw new Error(
      `MCP initialized notification failed (HTTP ${notification.response.status}): ${notification.text}`
    );
  }

  async function request(method, params = {}) {
    const id = nextId++;
    const { response, messages, text } = await post({ jsonrpc: '2.0', id, method, params });
    const message = messages.find((item) => item.id === id) ?? messages.find((item) => item.id !== undefined);
    if (!message) {
      throw new Error(
        `MCP ${method} returned no JSON-RPC response (HTTP ${response.status}): ${text || '<empty>'}`
      );
    }
    if (message.error) throw new RpcError(message);
    return message.result;
  }

  return { request };
}

function toolText(result) {
  assert.ok(
    result && Array.isArray(result.content),
    `Expected an MCP tool result with content, got ${JSON.stringify(result)}`
  );
  return result.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
}

function toolSuccess(result, label) {
  assert.notEqual(
    result?.isError,
    true,
    `${label}: MCP tool returned an error: ${JSON.stringify(result)}`
  );
  return result;
}

function parseToolJson(result, label) {
  toolSuccess(result, label);
  const text = toolText(result);
  try {
    return JSON.parse(text);
  } catch {
    assert.fail(`${label}: expected JSON tool text, got: ${text}`);
  }
}

function asList(value, label, keys = []) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    for (const key of keys) {
      if (Array.isArray(value[key])) return value[key];
    }
  }
  assert.fail(`${label}: expected an array or wrapper object, got ${JSON.stringify(value)}`);
}

async function callTool(client, name, args, label, { expectError = false } = {}) {
  let result;
  try {
    result = await client.request('tools/call', { name, arguments: args });
  } catch (error) {
    if (error instanceof RpcError) {
      if (expectError) return error;
      throw error;
    }
    throw error;
  }
  if (expectError) {
    assert.equal(
      result.isError,
      true,
      `${label ?? name}: expected an MCP tool error, got ${JSON.stringify(result)}`
    );
    return result;
  }
  return toolSuccess(result, label ?? name);
}

async function toolNames(client) {
  const result = await client.request('tools/list', {});
  assert.ok(Array.isArray(result.tools), 'tools/list should return a tools array');
  return result.tools.map((tool) => tool.name).sort();
}

function assertToolSet(actual, expected, label) {
  assert.deepEqual(
    [...actual].sort(),
    [...expected].sort(),
    `${label}: unexpected MCP tool set`
  );
}

async function getMcpTools(base, endpoint, label) {
  const client = await createMcpClient(base, endpoint);
  return { client, names: await toolNames(client) };
}

function seedLegacyDatabase(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, DB_FILE));
  db.pragma('journal_mode = WAL');
  db.exec(LEGACY_DDL);
  const insertEntry = db.prepare(
    `INSERT INTO entries(id, title, category, status, summary, content, tags, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const entry of LEGACY.entries) {
    insertEntry.run(
      entry.id,
      entry.title,
      entry.category,
      entry.status,
      entry.summary,
      entry.content,
      entry.tags,
      entry.created_at,
      entry.updated_at
    );
  }
  db.prepare('INSERT INTO entry_links(source_id, target_id, relation) VALUES (?, ?, ?)').run(
    LEGACY.links[0].source_id,
    LEGACY.links[0].target_id,
    LEGACY.links[0].relation
  );
  const insertRevision = db.prepare(
    'INSERT INTO revisions(id, entry_id, snapshot, created_at) VALUES (?, ?, ?, ?)'
  );
  for (const revision of LEGACY.revisions) {
    insertRevision.run(revision.id, revision.entry_id, revision.snapshot, revision.created_at);
  }
  // Bump the AUTOINCREMENT high-water mark and then remove the row, so the
  // migration has to preserve a sequence above the surviving maximum (2).
  insertRevision.run(7, 'LORE-OLD1', '{"deleted":true}', '2025-01-09T00:00:00.000Z');
  db.prepare('DELETE FROM revisions WHERE id = 7').run();
  const term = LEGACY.terminology;
  db.prepare(
    `INSERT INTO terminology(id, term, definition, aliases, related_entry_ids, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    term.id,
    term.term,
    term.definition,
    term.aliases,
    term.related_entry_ids,
    term.created_at,
    term.updated_at
  );
  db.prepare('INSERT INTO module_settings(module_id, enabled) VALUES (?, ?)').run('terminology', 0);
  db.close();
}

test('v0.1 database migrates entries, links, revisions, glossary and module preferences into the default project', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'lore-migration-'));
  let server;
  t.after(async () => {
    await server?.stop();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  seedLegacyDatabase(dataDir);
  server = await startServer(dataDir);
  let base = server.base;

  // The migration keeps every legacy row, raw snapshot and timestamp, scoped to "default".
  let db = new Database(path.join(dataDir, DB_FILE), { readonly: true });
  try {
    assert.equal(db.pragma('user_version', { simple: true }), 1, 'schema version');
    assert.deepEqual(
      db.prepare('SELECT id, name, brief FROM projects').all(),
      [{ id: 'default', name: 'Default Project', brief: '' }],
      'migration should create exactly the default project'
    );

    for (const table of ['entries', 'terminology', 'entry_links', 'module_settings', 'revisions']) {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
      assert.ok(columns.includes('project_id'), `${table} should be project-scoped`);
      const outsideDefault = db
        .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE project_id IS NOT 'default'`)
        .get().count;
      assert.equal(outsideDefault, 0, `${table} rows should belong to the default project`);
    }

    for (const legacyEntry of LEGACY.entries) {
      const migrated = db
        .prepare('SELECT * FROM entries WHERE project_id = ? AND id = ?')
        .get('default', legacyEntry.id);
      assert.ok(migrated, `legacy entry ${legacyEntry.id} should survive migration`);
      assert.equal(migrated.title, legacyEntry.title);
      assert.equal(migrated.category, legacyEntry.category);
      assert.equal(migrated.status, legacyEntry.status);
      assert.equal(migrated.summary, legacyEntry.summary);
      assert.equal(migrated.content, legacyEntry.content);
      assert.equal(migrated.tags, legacyEntry.tags);
      assert.equal(migrated.created_at, legacyEntry.created_at);
      assert.equal(migrated.updated_at, legacyEntry.updated_at);
    }

    assert.deepEqual(
      db
        .prepare(
          'SELECT source_id, target_id, relation FROM entry_links WHERE project_id = ? ORDER BY source_id, target_id, relation'
        )
        .all('default'),
      LEGACY.links,
      'legacy links should be preserved'
    );

    assert.deepEqual(
      db
        .prepare('SELECT id, project_id, entry_id, snapshot, created_at FROM revisions ORDER BY id')
        .all(),
      LEGACY.revisions.map((revision) => ({ ...revision, project_id: 'default' })),
      'legacy revisions, including an orphan, should keep their ids, raw snapshots and timestamps'
    );
    assert.equal(
      db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'revisions'").get()?.seq,
      7,
      'migration should preserve the revision AUTOINCREMENT high-water mark'
    );

    const term = LEGACY.terminology;
    const migratedTerm = db
      .prepare('SELECT * FROM terminology WHERE project_id = ? AND id = ?')
      .get('default', term.id);
    assert.ok(migratedTerm, 'legacy glossary term should survive migration');
    assert.equal(migratedTerm.term, term.term);
    assert.equal(migratedTerm.definition, term.definition);
    assert.equal(migratedTerm.aliases, term.aliases);
    assert.equal(migratedTerm.related_entry_ids, term.related_entry_ids);
    assert.equal(migratedTerm.created_at, term.created_at);
    assert.equal(migratedTerm.updated_at, term.updated_at);

    assert.deepEqual(
      db
        .prepare('SELECT project_id, module_id, enabled FROM module_settings ORDER BY project_id, module_id')
        .all(),
      [{ project_id: 'default', module_id: 'terminology', enabled: 0 }],
      'legacy module preference should move to the default project'
    );
  } finally {
    db.close();
  }

  // REST view of the migrated project.
  const projects = (await api(base, 'GET', '/api/projects', { expect: 200 })).json;
  assert.ok(Array.isArray(projects));
  assert.equal(projects.length, 1);
  assertProjectShape(projects[0], 'migrated project');
  assert.equal(projects[0].id, 'default');
  assert.equal(projects[0].name, 'Default Project');

  const entries = (await api(base, 'GET', projectRoute('default', '/entries'), { expect: 200 })).json;
  assert.ok(Array.isArray(entries));
  assert.equal(entries.length, 2, 'migrated entry count');
  const old1 = entries.find((entry) => entry.id === 'LORE-OLD1');
  const old2 = entries.find((entry) => entry.id === 'LORE-OLD2');
  assert.ok(old1 && old2);
  assert.equal(old1.title, 'The Sunken Gate');
  assert.equal(old1.category, 'locations');
  assert.equal(old1.status, 'published');
  assert.equal(old1.summary, 'A gate beneath the sea.');
  assert.deepEqual(old1.tags, ['legacy', 'water']);
  assert.equal(old2.title, 'The Tide Wardens');

  const detail = (await api(base, 'GET', projectRoute('default', '/entries/LORE-OLD1'), { expect: 200 }))
    .json;
  assert.equal(detail.title, 'The Sunken Gate');
  assert.equal(detail.content, 'The gate was built long ago.');
  assert.deepEqual(detail.links, [{ target_id: 'LORE-OLD2', relation: 'references' }]);

  assert.equal(moduleEnabled((await api(base, 'GET', projectRoute('default', '/modules'), { expect: 200 })).json, 'terminology'), false, 'migrated module preference should disable terminology');
  expectStatus(
    await http(base, 'GET', projectRoute('default', '/terminology')),
    404,
    'disabled terminology should not be served over REST'
  );
  const disabledSearch = (
    await api(base, 'GET', projectRoute('default', '/search?q=Veil'), { expect: 200 })
  ).json;
  assert.deepEqual(disabledSearch.entries, [], 'no entry matches the term Veil');
  assert.deepEqual(disabledSearch.terminology, [], 'disabled terminology should be excluded from search');

  const exportBefore = await http(base, 'GET', projectRoute('default', '/export/markdown'));
  expectStatus(exportBefore, 200, 'export migrated project');
  assert.match(exportBefore.headers.get('content-type') ?? '', /text\/markdown/);
  assert.match(exportBefore.text, /# The Sunken Gate/);
  assert.match(exportBefore.text, /# The Tide Wardens/);
  assert.match(exportBefore.text, /The gate was built long ago\./);

  // MCP sees the current module state and the project brief.
  let mcp = await getMcpTools(base, '/mcp/default', 'mcp after migration');
  assertToolSet(mcp.names, SCOPED_MCP_TOOLS_WITHOUT_TERMINOLOGY, 'migrated project MCP tools');
  await callTool(mcp.client, 'get_terminology', { projectId: 'default' }, 'disabled glossary tool', {
    expectError: true,
  });
  const migratedProjects = asList(
    parseToolJson(
      await callTool(mcp.client, 'list_projects', {}, 'list_projects after migration'),
      'list_projects'
    ),
    'list_projects',
    ['projects']
  );
  assert.ok(migratedProjects.some((project) => project.id === 'default'));
  const briefText = toolText(
    await callTool(mcp.client, 'get_project_brief', { projectId: 'default' }, 'get_project_brief')
  );
  assert.match(briefText, /Default Project/);

  // Restarting must not migrate twice and must keep the disabled module preference.
  await server.stop();
  server = await startServer(dataDir);
  base = server.base;

  db = new Database(path.join(dataDir, DB_FILE), { readonly: true });
  try {
    assert.equal(db.pragma('user_version', { simple: true }), 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM entries').get().count, 2, 'entries after restart');
    assert.equal(
      db.prepare('SELECT COUNT(*) AS count FROM revisions').get().count,
      LEGACY.revisions.length,
      'revisions after restart'
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 1, 'projects after restart');
    assert.equal(
      db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'revisions'").get()?.seq,
      7,
      'revision sequence should survive a restart'
    );
  } finally {
    db.close();
  }
  const projectsAfterRestart = (await api(base, 'GET', '/api/projects', { expect: 200 })).json;
  assert.equal(projectsAfterRestart.length, 1, 'restart should not create a second project');
  expectStatus(
    await http(base, 'GET', projectRoute('default', '/terminology')),
    404,
    'disabled terminology should stay disabled after restart'
  );
  mcp = await getMcpTools(base, '/mcp/default', 'mcp after restart');
  assertToolSet(mcp.names, SCOPED_MCP_TOOLS_WITHOUT_TERMINOLOGY, 'MCP tools after restart');

  // Re-enabling the module exposes the preserved glossary.
  const enabled = await api(base, 'PATCH', projectRoute('default', '/modules/terminology'), {
    body: { enabled: true },
    expect: 200,
  });
  assert.equal(enabled.json.enabled, true, 'PATCH module should return the new state');
  assert.equal(moduleEnabled((await api(base, 'GET', projectRoute('default', '/modules'), { expect: 200 })).json, 'terminology'), true);

  const terms = (await api(base, 'GET', projectRoute('default', '/terminology'), { expect: 200 })).json;
  assert.ok(Array.isArray(terms));
  const veil = terms.find((term) => term.term === 'Veil');
  assert.ok(veil, 'legacy glossary term should reappear after re-enable');
  assert.equal(veil.definition, 'A boundary between worlds.');
  assert.deepEqual(parsedJsonList(veil.aliases), ['The Veil']);
  assert.deepEqual(parsedJsonList(veil.related_entry_ids), ['LORE-OLD1']);

  const enabledSearch = (
    await api(base, 'GET', projectRoute('default', '/search?q=Veil'), { expect: 200 })
  ).json;
  assert.ok(
    enabledSearch.terminology.some((term) => term.term === 'Veil'),
    'enabled terminology should reappear in search'
  );

  mcp = await getMcpTools(base, '/mcp/default', 'mcp after re-enable');
  assertToolSet(mcp.names, SCOPED_MCP_TOOLS, 'MCP tools after re-enable');
  const glossary = asList(
    parseToolJson(
      await callTool(
        mcp.client,
        'get_terminology',
        { projectId: 'default', query: 'Veil' },
        'get_terminology after re-enable'
      ),
      'get_terminology'
    ),
    'get_terminology',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.ok(
    glossary.some((term) => term.term === 'Veil' && term.definition === 'A boundary between worlds.'),
    'MCP glossary should expose the migrated term'
  );

  const migratedEntryText = toolText(
    await callTool(mcp.client, 'get_entry', { projectId: 'default', id: 'LORE-OLD1' }, 'get_entry migrated')
  );
  assert.match(migratedEntryText, /The Sunken Gate/);
  assert.match(migratedEntryText, /The gate was built long ago\./);

  // Migrated content must stay inside the default project.
  const other = await createProject(base, 'Other Project', 'A separate project');
  const otherEntries = (await api(base, 'GET', projectRoute(other.id, '/entries'), { expect: 200 })).json;
  assert.deepEqual(otherEntries, [], 'a new project must not inherit migrated entries');
  const otherSearch = (
    await api(base, 'GET', projectRoute(other.id, '/search?q=Sunken'), { expect: 200 })
  ).json;
  assert.deepEqual(otherSearch.entries, []);
  assert.deepEqual(otherSearch.terminology, []);
  const otherMcp = await getMcpTools(base, `/mcp/${encodeURIComponent(other.id)}`, 'other project mcp');
  const otherSearchTool = asList(
    parseToolJson(
      await callTool(
        otherMcp.client,
        'search_lore',
        { projectId: other.id, query: 'Sunken' },
        'search_lore for other project'
      ),
      'search_lore'
    ),
    'search_lore',
    ['entries', 'results']
  );
  assert.deepEqual(otherSearchTool, [], 'migrated entries must not leak into another project MCP scope');

  // The first edit after migration keeps numbering above the legacy high-water mark.
  await api(base, 'PUT', projectRoute('default', '/entries/LORE-OLD1'), {
    body: { content: 'The gate was reopened.' },
    expect: 200,
  });
  const oldRevisions = (await api(base, 'GET', projectRoute('default', '/entries/LORE-OLD1/revisions'), { expect: 200 }))
    .json;
  assert.ok(Array.isArray(oldRevisions));
  assert.equal(oldRevisions[0]?.id, 8, 'an edit after migration must not reuse legacy revision ids');
  assert.equal(oldRevisions[0]?.entry_id, 'LORE-OLD1');
  assert.equal(JSON.parse(oldRevisions[0]?.snapshot ?? '{}').content, 'The gate was built long ago.');
});

test('fresh database project isolation, duplicate ids, search, export, brief and MCP scoping', async (t) => {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'lore-fresh-'));
  let server;
  t.after(async () => {
    await server?.stop();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  server = await startServer(dataDir);
  const base = server.base;

  // Fresh database schema and seeded default project.
  let db = new Database(path.join(dataDir, DB_FILE), { readonly: true });
  try {
    assert.equal(db.pragma('user_version', { simple: true }), 1);
    assert.deepEqual(
      db.prepare('SELECT id, name, brief FROM projects').all(),
      [{ id: 'default', name: 'Default Project', brief: '' }]
    );
    const entryColumns = db.prepare('PRAGMA table_info(entries)').all();
    assert.equal(entryColumns.find((column) => column.name === 'project_id')?.pk, 1, 'entries PK part 1');
    assert.equal(entryColumns.find((column) => column.name === 'id')?.pk, 2, 'entries PK part 2');
    for (const table of ['entries', 'terminology', 'entry_links', 'module_settings', 'revisions']) {
      assert.ok(
        db.prepare(`PRAGMA table_info(${table})`).all().some((column) => column.name === 'project_id'),
        `${table} should be project-scoped`
      );
    }
  } finally {
    db.close();
  }

  const initialProjects = (await api(base, 'GET', '/api/projects', { expect: 200 })).json;
  assert.equal(initialProjects.length, 1, 'fresh DB should list only the default project');
  assertProjectShape(initialProjects[0], 'fresh default project');
  assert.equal(initialProjects[0].id, 'default');

  const defaultProject = (await api(base, 'GET', projectRoute('default'), { expect: 200 })).json;
  assertProjectShape(defaultProject, 'GET default project');
  assert.equal(defaultProject.name, 'Default Project');
  assert.equal(moduleEnabled((await api(base, 'GET', projectRoute('default', '/modules'), { expect: 200 })).json, 'terminology'), true, 'fresh projects should enable terminology by default');

  // The global MCP endpoint exposes only the non-scoped tools.
  const globalMcp = await getMcpTools(base, '/mcp', 'global mcp');
  assertToolSet(globalMcp.names, GLOBAL_MCP_TOOLS, 'global MCP tools');
  await callTool(globalMcp.client, 'search_lore', { projectId: 'default', query: 'anything' }, 'search_lore at global endpoint', { expectError: true });
  await callTool(globalMcp.client, 'get_entry', { projectId: 'default', id: 'LORE-OLD1' }, 'get_entry at global endpoint', { expectError: true });
  await callTool(globalMcp.client, 'list_lore_categories', { projectId: 'default' }, 'list_lore_categories at global endpoint', { expectError: true });
  await callTool(globalMcp.client, 'get_terminology', { projectId: 'default' }, 'get_terminology at global endpoint', { expectError: true });

  const alpha = await createProject(base, 'Alpha Reach', 'Alpha brief v1');
  const beta = await createProject(base, 'Beta Reach', 'Beta brief');
  assert.notEqual(alpha.id, beta.id);
  assert.notEqual(alpha.id, 'default');

  const projectList = (await api(base, 'GET', '/api/projects', { expect: 200 })).json;
  assert.equal(projectList.length, 3);
  assert.deepEqual(
    projectList.map((project) => project.id).sort(),
    ['default', alpha.id, beta.id].sort()
  );
  for (const project of projectList) assertProjectShape(project, 'project list item');

  // PATCH updates the brief/name and returns the full project.
  const updatedAlpha = (
    await api(base, 'PATCH', projectRoute(alpha.id), {
      body: { name: 'Alpha Reach Revised', brief: 'A revised brief for alpha' },
      expect: 200,
    })
  ).json;
  assertProjectShape(updatedAlpha, 'PATCH project');
  assert.equal(updatedAlpha.id, alpha.id);
  assert.equal(updatedAlpha.name, 'Alpha Reach Revised');
  assert.equal(updatedAlpha.brief, 'A revised brief for alpha');
  assert.equal(updatedAlpha.created_at, alpha.created_at);
  assert.deepEqual(
    (await api(base, 'GET', projectRoute(alpha.id), { expect: 200 })).json,
    updatedAlpha,
    'GET project should return the updated project'
  );

  const alphaProjects = asList(
    parseToolJson(
      await callTool(globalMcp.client, 'list_projects', {}, 'list_projects'),
      'list_projects'
    ),
    'list_projects',
    ['projects']
  );
  assert.equal(alphaProjects.length, 3);
  assert.ok(
    alphaProjects.some(
      (project) => project.id === alpha.id && project.name === 'Alpha Reach Revised'
    ),
    'list_projects should reflect the PATCH'
  );
  const alphaBrief = toolText(
    await callTool(globalMcp.client, 'get_project_brief', { projectId: alpha.id }, 'get_project_brief alpha')
  );
  assert.match(alphaBrief, /Alpha Reach Revised/);
  assert.match(alphaBrief, /A revised brief for alpha/);

  // Entries: ids are unique per project, not globally.
  await createEntry(base, alpha.id, {
    id: 'SHARED-CODE',
    title: 'Alpha Shared Entry',
    category: 'alpha-cat',
    status: 'published',
    summary: 'Alpha summary',
    content: 'alpha-token content',
    tags: ['alpha'],
  });
  await createEntry(base, alpha.id, {
    id: 'ALPHA-ONLY',
    title: 'Alpha Only Entry',
    category: 'alpha-cat',
    content: 'second alpha-token mention',
  });
  await createEntry(base, alpha.id, {
    id: 'ALPHA-THIRD',
    title: 'Alpha Third Entry',
    category: 'other-cat',
    content: 'third alpha-token mention',
  });
  await createEntry(base, alpha.id, {
    id: 'ALPHA-LINK-SOURCE',
    title: 'Alpha Link Source',
    category: 'other-cat',
    content: 'source for links',
  });
  await createEntry(base, alpha.id, {
    id: 'ALPHA-TARGET',
    title: 'Alpha Target',
    category: 'other-cat',
    content: 'target for links',
  });
  assert.equal(
    (await api(base, 'POST', projectRoute(alpha.id, '/entries'), {
      body: {
        id: 'SHARED-CODE',
        title: 'Duplicate Alpha Entry',
        category: 'alpha-cat',
      },
    })).status,
    409,
    'duplicate entry id within one project should be rejected'
  );
  await createEntry(base, beta.id, {
    id: 'SHARED-CODE',
    title: 'Beta Shared Entry',
    category: 'beta-cat',
    summary: 'Beta summary',
    content: 'beta-token content',
    tags: ['beta'],
  });
  await createEntry(base, beta.id, {
    id: 'BETA-ONLY',
    title: 'Beta Only Entry',
    category: 'beta-cat',
    content: 'beta-token only',
  });

  const alphaShared = (
    await api(base, 'GET', projectRoute(alpha.id, '/entries/SHARED-CODE'), { expect: 200 })
  ).json;
  assert.equal(alphaShared.title, 'Alpha Shared Entry');
  assert.deepEqual(alphaShared.tags, ['alpha']);
  const betaShared = (
    await api(base, 'GET', projectRoute(beta.id, '/entries/SHARED-CODE'), { expect: 200 })
  ).json;
  assert.equal(betaShared.title, 'Beta Shared Entry');
  assert.deepEqual(betaShared.tags, ['beta']);
  expectStatus(
    await http(base, 'GET', projectRoute(alpha.id, '/entries/BETA-ONLY')),
    404,
    'beta entry must not be reachable through alpha'
  );
  expectStatus(
    await http(base, 'GET', projectRoute(beta.id, '/entries/ALPHA-ONLY')),
    404,
    'alpha entry must not be reachable through beta'
  );

  const alphaEntryList = (await api(base, 'GET', projectRoute(alpha.id, '/entries'), { expect: 200 })).json;
  assert.equal(alphaEntryList.length, 5);
  assert.ok(alphaEntryList.every((entry) => entry.id !== 'BETA-ONLY'));
  const betaEntryList = (await api(base, 'GET', projectRoute(beta.id, '/entries'), { expect: 200 })).json;
  assert.equal(betaEntryList.length, 2);

  // REST search stays within the project.
  const alphaSearch = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q=alpha-token'), { expect: 200 })
  ).json;
  assert.deepEqual(
    alphaSearch.entries.map((entry) => entry.id).sort(),
    ['ALPHA-ONLY', 'ALPHA-THIRD', 'SHARED-CODE']
  );
  assert.deepEqual(alphaSearch.terminology, []);
  const betaSearch = (
    await api(base, 'GET', projectRoute(beta.id, '/search?q=alpha-token'), { expect: 200 })
  ).json;
  assert.deepEqual(betaSearch.entries, [], 'alpha content must not leak into beta search');
  assert.deepEqual(betaSearch.terminology, []);
  const emptySearch = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q='), { expect: 200 })
  ).json;
  assert.deepEqual(emptySearch, { entries: [], terminology: [] });

  // Links are project-scoped and replacement is atomic.
  const initialLinks = await api(base, 'PUT', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE/links'), {
    body: { links: [{ target_id: 'ALPHA-TARGET', relation: 'references' }] },
    expect: 200,
  });
  assert.deepEqual(initialLinks.json.links, [{ target_id: 'ALPHA-TARGET', relation: 'references' }]);
  expectStatus(
    await http(base, 'PUT', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE/links'), {
      links: [{ target_id: 'BETA-ONLY', relation: 'cross-project' }],
    }),
    404,
    'cross-project link target'
  );
  let linksNow = (
    await api(base, 'GET', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE'), { expect: 200 })
  ).json.links;
  assert.deepEqual(
    linksNow,
    [{ target_id: 'ALPHA-TARGET', relation: 'references' }],
    'failed link replacement must preserve existing links'
  );
  expectStatus(
    await http(base, 'PUT', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE/links'), {
      links: [
        { target_id: 'ALPHA-TARGET', relation: 'references' },
        { target_id: 'BETA-ONLY', relation: 'cross-project' },
      ],
    }),
    404,
    'mixed valid and cross-project link targets'
  );
  expectStatus(
    await http(base, 'PUT', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE/links'), {
      links: [{ target_id: 'NO-SUCH-ENTRY', relation: 'missing' }],
    }),
    404,
    'missing link target'
  );
  linksNow = (
    await api(base, 'GET', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE'), { expect: 200 })
  ).json.links;
  assert.deepEqual(
    linksNow,
    [{ target_id: 'ALPHA-TARGET', relation: 'references' }],
    'every failed link replacement must preserve existing links'
  );
  expectStatus(
    await http(base, 'PUT', projectRoute(beta.id, '/entries/BETA-ONLY/links'), {
      links: [{ target_id: 'ALPHA-TARGET', relation: 'cross-project' }],
    }),
    404,
    'beta entry must not link to an alpha target'
  );
  const replacedLinks = await api(base, 'PUT', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE/links'), {
    body: { links: [{ target_id: 'ALPHA-TARGET', relation: 'updated' }] },
    expect: 200,
  });
  assert.deepEqual(replacedLinks.json.links, [{ target_id: 'ALPHA-TARGET', relation: 'updated' }]);
  linksNow = (
    await api(base, 'GET', projectRoute(alpha.id, '/entries/ALPHA-LINK-SOURCE'), { expect: 200 })
  ).json.links;
  assert.deepEqual(linksNow, [{ target_id: 'ALPHA-TARGET', relation: 'updated' }]);

  // Terminology is also project-scoped.
  const alphaTermId = await createTerm(base, alpha.id, {
    term: 'Alpha Term',
    definition: 'Definition for Alpha Term',
    aliases: ['Alpha Alias'],
  });
  assert.equal(typeof alphaTermId, 'string');
  await createTerm(base, alpha.id, { term: 'Shared Term', definition: 'Alpha definition of Shared Term' });
  await createTerm(base, beta.id, { term: 'Shared Term', definition: 'Beta definition of Shared Term' });
  await createTerm(base, beta.id, { term: 'Beta Term', definition: 'Beta only definition' });
  const duplicateTerm = await http(base, 'POST', projectRoute(alpha.id, '/terminology'), {
    term: 'Shared Term',
    definition: 'Duplicate inside Alpha',
  });
  assert.equal(duplicateTerm.status, 409, 'duplicate term within one project should be rejected');

  const alphaTerms = (await api(base, 'GET', projectRoute(alpha.id, '/terminology'), { expect: 200 })).json;
  const betaTerms = (await api(base, 'GET', projectRoute(beta.id, '/terminology'), { expect: 200 })).json;
  assert.deepEqual(alphaTerms.map((term) => term.term).sort(), ['Alpha Term', 'Shared Term']);
  assert.deepEqual(betaTerms.map((term) => term.term).sort(), ['Beta Term', 'Shared Term']);
  assert.equal(alphaTerms.find((term) => term.term === 'Shared Term').definition, 'Alpha definition of Shared Term');
  assert.equal(betaTerms.find((term) => term.term === 'Shared Term').definition, 'Beta definition of Shared Term');
  assert.deepEqual(parsedJsonList(alphaTerms.find((term) => term.term === 'Alpha Term').aliases), ['Alpha Alias']);

  const alphaTermSearch = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q=Shared%20Term'), { expect: 200 })
  ).json;
  assert.ok(alphaTermSearch.terminology.some((term) => term.term === 'Shared Term' && term.definition === 'Alpha definition of Shared Term'));
  assert.ok(!alphaTermSearch.terminology.some((term) => term.definition === 'Beta definition of Shared Term'));
  const betaTermSearch = (
    await api(base, 'GET', projectRoute(beta.id, '/search?q=Shared%20Term'), { expect: 200 })
  ).json;
  assert.ok(betaTermSearch.terminology.some((term) => term.term === 'Shared Term' && term.definition === 'Beta definition of Shared Term'));
  const betaAlphaTermSearch = (
    await api(base, 'GET', projectRoute(beta.id, '/search?q=Alpha%20Term'), { expect: 200 })
  ).json;
  assert.deepEqual(betaAlphaTermSearch.terminology, [], 'alpha glossary terms must not leak into beta search');

  // Export only contains the project's entries.
  const alphaExport = await http(base, 'GET', projectRoute(alpha.id, '/export/markdown'));
  expectStatus(alphaExport, 200, 'alpha markdown export');
  assert.match(alphaExport.headers.get('content-type') ?? '', /text\/markdown/);
  assert.match(alphaExport.text, /# Alpha Shared Entry/);
  assert.match(alphaExport.text, /# Alpha Only Entry/);
  assert.doesNotMatch(alphaExport.text, /# Beta Shared Entry/);
  const betaExport = await http(base, 'GET', projectRoute(beta.id, '/export/markdown'));
  expectStatus(betaExport, 200, 'beta markdown export');
  assert.match(betaExport.text, /# Beta Shared Entry/);
  assert.doesNotMatch(betaExport.text, /# Alpha Only Entry/);

  // Project-scoped MCP endpoint.
  let alphaMcp = await getMcpTools(base, `/mcp/${encodeURIComponent(alpha.id)}`, 'alpha mcp');
  assertToolSet(alphaMcp.names, SCOPED_MCP_TOOLS, 'alpha MCP tools');
  let alphaSearchTool = parseToolJson(
    await callTool(alphaMcp.client, 'search_lore', { projectId: alpha.id, query: 'alpha-token' }, 'search_lore alpha'),
    'search_lore alpha'
  );
  alphaSearchTool = asList(alphaSearchTool, 'search_lore', ['entries', 'results']);
  assert.deepEqual(
    alphaSearchTool.map((entry) => entry.id).sort(),
    ['ALPHA-ONLY', 'ALPHA-THIRD', 'SHARED-CODE']
  );
  const limited = asList(
    parseToolJson(
      await callTool(
        alphaMcp.client,
        'search_lore',
        { projectId: alpha.id, query: 'alpha-token', limit: 2 },
        'search_lore limit'
      ),
      'search_lore limit'
    ),
    'search_lore limit',
    ['entries', 'results']
  );
  assert.equal(limited.length, 2, 'search_lore should honor the limit parameter');

  await callTool(alphaMcp.client, 'search_lore', { projectId: beta.id, query: 'beta-token' }, 'search_lore mismatched project', { expectError: true });
  await callTool(alphaMcp.client, 'get_entry', { projectId: beta.id, id: 'BETA-ONLY' }, 'get_entry mismatched project', { expectError: true });
  await callTool(alphaMcp.client, 'list_lore_categories', { projectId: beta.id }, 'list_lore_categories mismatched project', { expectError: true });
  await callTool(alphaMcp.client, 'get_terminology', { projectId: beta.id, query: 'Beta' }, 'get_terminology mismatched project', { expectError: true });
  await callTool(alphaMcp.client, 'get_entry', { projectId: alpha.id, id: 'BETA-ONLY' }, 'get_entry beta id in alpha project', { expectError: true });

  const alphaEntryText = toolText(
    await callTool(alphaMcp.client, 'get_entry', { projectId: alpha.id, id: 'ALPHA-ONLY' }, 'get_entry alpha')
  );
  assert.match(alphaEntryText, /Alpha Only Entry/);
  assert.match(alphaEntryText, /second alpha-token mention/);

  const alphaCategories = asList(
    parseToolJson(
      await callTool(alphaMcp.client, 'list_lore_categories', { projectId: alpha.id }, 'list_lore_categories alpha'),
      'list_lore_categories alpha'
    ),
    'list_lore_categories',
    ['categories', 'rows']
  );
  assert.deepEqual(
    alphaCategories.map((category) => [category.category, category.count]).sort(),
    [
      ['alpha-cat', 2],
      ['other-cat', 3],
    ]
  );
  const alphaMcpTerms = asList(
    parseToolJson(
      await callTool(alphaMcp.client, 'get_terminology', { projectId: alpha.id }, 'get_terminology alpha'),
      'get_terminology alpha'
    ),
    'get_terminology alpha',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.deepEqual(alphaMcpTerms.map((term) => term.term).sort(), ['Alpha Term', 'Shared Term']);
  assert.ok(alphaMcpTerms.every((term) => term.definition !== 'Beta definition of Shared Term'));
  const sharedDefinitions = asList(
    parseToolJson(
      await callTool(alphaMcp.client, 'get_terminology', { projectId: alpha.id, query: 'Shared' }, 'get_terminology query alpha'),
      'get_terminology query alpha'
    ),
    'get_terminology query alpha',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.deepEqual(sharedDefinitions.map((term) => [term.term, term.definition]), [['Shared Term', 'Alpha definition of Shared Term']]);

  const betaMcp = await getMcpTools(base, `/mcp/${encodeURIComponent(beta.id)}`, 'beta mcp');
  assertToolSet(betaMcp.names, SCOPED_MCP_TOOLS, 'beta MCP tools');
  const betaMcpTerms = asList(
    parseToolJson(
      await callTool(betaMcp.client, 'get_terminology', { projectId: beta.id }, 'get_terminology beta'),
      'get_terminology beta'
    ),
    'get_terminology beta',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.deepEqual(betaMcpTerms.map((term) => term.term).sort(), ['Beta Term', 'Shared Term']);
  assert.ok(betaMcpTerms.some((term) => term.term === 'Shared Term' && term.definition === 'Beta definition of Shared Term'));
  const betaSearchTool = asList(
    parseToolJson(
      await callTool(betaMcp.client, 'search_lore', { projectId: beta.id, query: 'beta-token' }, 'search_lore beta'),
      'search_lore beta'
    ),
    'search_lore',
    ['entries', 'results']
  );
  assert.deepEqual(betaSearchTool.map((entry) => entry.id).sort(), ['BETA-ONLY', 'SHARED-CODE']);
  const betaMutualSearch = asList(
    parseToolJson(
      await callTool(betaMcp.client, 'search_lore', { projectId: beta.id, query: 'alpha-token' }, 'search_lore beta isolation'),
      'search_lore beta isolation'
    ),
    'search_lore',
    ['entries', 'results']
  );
  assert.deepEqual(betaMutualSearch, [], 'MCP search must not leak alpha entries into beta');
  assertToolSet(
    (await getMcpTools(base, `/mcp/${encodeURIComponent(beta.id)}`, 'beta mcp global tools')).names,
    SCOPED_MCP_TOOLS,
    'beta MCP tools stay complete'
  );

  // Disabling Terminology: REST 404, search empty, MCP tool absent, beta unaffected.
  const disabled = await api(base, 'PATCH', projectRoute(alpha.id, '/modules/terminology'), {
    body: { enabled: false },
    expect: 200,
  });
  assert.equal(disabled.json.enabled, false);
  assert.equal(moduleEnabled((await api(base, 'GET', projectRoute(alpha.id, '/modules'), { expect: 200 })).json, 'terminology'), false);
  assert.equal(moduleEnabled((await api(base, 'GET', projectRoute(beta.id, '/modules'), { expect: 200 })).json, 'terminology'), true, 'disabling terminology in alpha must not affect beta');

  expectStatus(
    await http(base, 'GET', projectRoute(alpha.id, '/terminology')),
    404,
    'disabled terminology GET should be 404'
  );
  expectStatus(
    await http(base, 'POST', projectRoute(alpha.id, '/terminology'), {
      term: 'Blocked Term',
      definition: 'must not be created while disabled',
    }),
    404,
    'disabled terminology POST should be 404'
  );
  const disabledTermSearch = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q=Shared%20Term'), { expect: 200 })
  ).json;
  assert.deepEqual(disabledTermSearch.entries, []);
  assert.deepEqual(disabledTermSearch.terminology, [], 'disabled terminology should be omitted from search');
  const stillSearchable = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q=alpha-token'), { expect: 200 })
  ).json;
  assert.equal(stillSearchable.entries.length, 3, 'entry search should keep working while terminology is disabled');

  alphaMcp = await getMcpTools(base, `/mcp/${encodeURIComponent(alpha.id)}`, 'alpha mcp disabled terminology');
  assertToolSet(alphaMcp.names, SCOPED_MCP_TOOLS_WITHOUT_TERMINOLOGY, 'alpha MCP tools with terminology disabled');
  await callTool(alphaMcp.client, 'get_terminology', { projectId: alpha.id }, 'disabled terminology tool', {
    expectError: true,
  });
  const betaStillEnabled = await getMcpTools(base, `/mcp/${encodeURIComponent(beta.id)}`, 'beta mcp still enabled');
  assertToolSet(betaStillEnabled.names, SCOPED_MCP_TOOLS, 'beta MCP tools while alpha terminology is disabled');
  const betaStillGetsTerms = asList(
    parseToolJson(
      await callTool(betaStillEnabled.client, 'get_terminology', { projectId: beta.id }, 'beta glossary while alpha disabled'),
      'beta glossary while alpha disabled'
    ),
    'get_terminology beta enabled',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.ok(betaStillGetsTerms.some((term) => term.term === 'Beta Term'));
  const betaTermsWhileAlphaDisabled = (await api(base, 'GET', projectRoute(beta.id, '/terminology'), { expect: 200 })).json;
  assert.deepEqual(betaTermsWhileAlphaDisabled.map((term) => term.term).sort(), ['Beta Term', 'Shared Term']);

  // Re-enabling restores the same terms, not just the routes.
  const reenabled = await api(base, 'PATCH', projectRoute(alpha.id, '/modules/terminology'), {
    body: { enabled: true },
    expect: 200,
  });
  assert.equal(reenabled.json.enabled, true);
  const restoredTerms = (await api(base, 'GET', projectRoute(alpha.id, '/terminology'), { expect: 200 })).json;
  assert.deepEqual(restoredTerms.map((term) => term.term).sort(), ['Alpha Term', 'Shared Term']);
  const restoredTerm = restoredTerms.find((term) => term.term === 'Shared Term');
  assert.equal(restoredTerm.definition, 'Alpha definition of Shared Term');
  assert.deepEqual(parsedJsonList(restoredTerms.find((term) => term.term === 'Alpha Term').aliases), ['Alpha Alias']);
  const restoredSearch = (
    await api(base, 'GET', projectRoute(alpha.id, '/search?q=Shared%20Term'), { expect: 200 })
  ).json;
  assert.ok(restoredSearch.terminology.some((term) => term.term === 'Shared Term' && term.definition === 'Alpha definition of Shared Term'));

  alphaMcp = await getMcpTools(base, `/mcp/${encodeURIComponent(alpha.id)}`, 'alpha mcp re-enabled');
  assertToolSet(alphaMcp.names, SCOPED_MCP_TOOLS, 'alpha MCP tools after re-enable');
  const restoredMcpTerms = asList(
    parseToolJson(
      await callTool(alphaMcp.client, 'get_terminology', { projectId: alpha.id }, 'get_terminology re-enabled'),
      'get_terminology re-enabled'
    ),
    'get_terminology re-enabled',
    ['terminology', 'terms', 'entries', 'rows']
  );
  assert.deepEqual(restoredMcpTerms.map((term) => term.term).sort(), ['Alpha Term', 'Shared Term']);
  assert.ok(restoredMcpTerms.every((term) => term.definition !== 'Beta definition of Shared Term'));

  // Legacy unscoped API routes must not exist anymore.
  for (const route of ['/api/entries', '/api/terminology', '/api/modules', '/api/search?q=x', '/api/export/markdown']) {
    expectStatus(await http(base, 'GET', route), 404, `legacy unscoped route ${route}`);
  }
});

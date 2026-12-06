/**
 * 业务流协作平台 —— MCP 服务器（步骤 9：MCP 通路）
 * 零依赖：stdio 上的 JSON-RPC 2.0（MCP 协议），逐行 JSON 报文
 *
 * 工具（导入 1 条 + 导出 2 条）：
 *   import_projects  导入方向：批量导入客户/项目结构化数据 → data/projects.csv（遵守数据契约_v1.md）
 *   query_data       导出方向：只读查询 5 张 CSV 任一表（应用自有 HTTP API 之外的 MCP 读取通路）
 *   create_archive   导出方向：批量归档包（ZIP：5 张 CSV + 追溯说明）→ exports/
 *
 * 写入纪律与 server.js 一致：只写 data/*.csv，串行同步写；表名白名单校验。
 * 运行：node tools/mcp-server.js   （由 MCP 客户端以 stdio 方式拉起）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const EXPORT_DIR = path.join(ROOT, 'exports');

const TABLES = {
  projects: 'projects.csv',
  stage_logs: 'stage_logs.csv',
  role_stage_map: 'role_stage_map.csv',
  users: 'users.csv',
  app_config: 'app_config.csv',
};
// projects.csv 字段（数据契约_v1.md）
const PROJECT_FIELDS = ['project_id', 'project_name', 'customer_name', 'current_stage', 'current_stage_name',
  'status', 'escalated_to', 'return_count', 'stage_started_at', 'created_at', 'updated_at', 'completed_at'];

/* ================= CSV 工具（与 app/server.js 保持一致） ================= */
function parseCSV(text) {
  const rows = []; let row = []; let field = ''; let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); field = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else if (c === '\r') { /* skip */ }
    else field += c;
  }
  if (field !== '' || row.length > 0) { row.push(field); if (row.some(x => x !== '')) rows.push(row); }
  return rows;
}
function toCSV(rows) {
  return rows.map(r => r.map(f => {
    const s = String(f == null ? '' : f);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n') + '\r\n';
}
function readTable(name) {
  const raw = parseCSV(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
  const header = raw[0] || [];
  return { header, rows: raw.slice(1).map(r => { const o = {}; header.forEach((h, i) => { o[h] = r[i] == null ? '' : r[i]; }); return o; }) };
}
function writeTable(name, table) {
  const rows = [table.header, ...table.rows.map(r => table.header.map(h => r[h] == null ? '' : r[h]))];
  fs.writeFileSync(path.join(DATA_DIR, name), toCSV(rows), 'utf8');
}
function nowStr() {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ================= ZIP（store-only，零依赖；UTF-8 文件名置标志位 0x0800） ================= */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0 ^ (-1);
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xFF];
  return (c ^ (-1)) >>> 0;
}
function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}
function buildZip(files) {
  // files: [{name, data(Buffer)}]
  const chunks = []; const central = []; let offset = 0;
  const { time, date } = dosDateTime(new Date());
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0); lfh.writeUInt16LE(20, 4); lfh.writeUInt16LE(0x0800, 6);
    lfh.writeUInt16LE(0, 8); lfh.writeUInt16LE(time, 10); lfh.writeUInt16LE(date, 12);
    lfh.writeUInt32LE(crc, 14); lfh.writeUInt32LE(f.data.length, 18); lfh.writeUInt32LE(f.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26); lfh.writeUInt16LE(0, 28);
    chunks.push(lfh, nameBuf, f.data);
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0); cdh.writeUInt16LE(20, 4); cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8); cdh.writeUInt16LE(0, 10); cdh.writeUInt16LE(time, 12); cdh.writeUInt16LE(date, 14);
    cdh.writeUInt32LE(crc, 16); cdh.writeUInt32LE(f.data.length, 20); cdh.writeUInt32LE(f.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28); cdh.writeUInt16LE(0, 30); cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34); cdh.writeUInt16LE(0, 36); cdh.writeUInt32LE(0, 38); cdh.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cdh, nameBuf]));
    offset += 30 + nameBuf.length + f.data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

/* ================= 工具实现 ================= */
function nextProjectId(existing) {
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  const ymd = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
  const today = existing.filter(r => r.project_id.startsWith('PRJ-' + ymd + '-'));
  const maxN = today.reduce((m, r) => {
    const n = Number(r.project_id.split('-')[2] || 0);
    return n > m ? n : m;
  }, 0);
  return `PRJ-${ymd}-${String(maxN + 1).padStart(3, '0')}`;
}

function toolImportProjects(args) {
  const list = args && Array.isArray(args.projects) ? args.projects : null;
  if (!list || !list.length) throw new Error('projects 必须是非空数组，每项含 project_name、customer_name');
  const t = readTable(TABLES.projects);
  const stages = readTable(TABLES.role_stage_map).rows;
  const created = [];
  for (const item of list) {
    const name = String(item.project_name || '').trim();
    const customer = String(item.customer_name || '').trim();
    if (!name || !customer) throw new Error('每项必须含 project_name 与 customer_name');
    // 幂等：同名 + 同客户视为重复，跳过
    if (t.rows.some(r => r.project_name === name && r.customer_name === customer)) {
      created.push({ project_name: name, customer_name: customer, skipped: '已存在同名同客户项目，跳过' });
      continue;
    }
    const stage = String(item.current_stage || '1').trim();
    const stageRow = stages.find(s => s.stage_no === stage);
    if (!stageRow) throw new Error(`current_stage=${stage} 无效，1–9 之外或不存在`);
    const status = ['active', 'escalated', 'completed'].includes(item.status) ? item.status : 'active';
    const now = nowStr();
    const row = {
      project_id: nextProjectId(t.rows),
      project_name: name, customer_name: customer,
      current_stage: stage, current_stage_name: stageRow.stage_name,
      status, escalated_to: '', return_count: '0',
      stage_started_at: now, created_at: now, updated_at: now, completed_at: status === 'completed' ? now : '',
    };
    t.rows.push(row);
    created.push({ project_id: row.project_id, project_name: name, customer_name: customer, current_stage: stage, status });
  }
  writeTable(TABLES.projects, t);
  return { ok: true, imported: created.length, detail: created };
}

function toolQueryData(args) {
  const key = String(args && args.table || '');
  if (!TABLES[key]) throw new Error('table 必须是：' + Object.keys(TABLES).join(' / '));
  const t = readTable(TABLES[key]);
  const limit = Math.max(0, Math.min(Number(args && args.limit) || 50, 500));
  return { table: key, total: t.rows.length, returned: Math.min(limit, t.rows.length), rows: t.rows.slice(0, limit) };
}

function toolCreateArchive() {
  if (!fs.existsSync(DATA_DIR)) throw new Error('data 目录不存在');
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const d = new Date(); const p = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const files = [];
  const manifest = [`业务流协作平台 · 批量归档包`, `生成时间：${nowStr()}`, `生成方式：MCP 工具 create_archive`, '', '包含文件（均来自 data/ 目录，逐表全量）：'];
  for (const key of Object.keys(TABLES)) {
    const name = TABLES[key];
    const buf = fs.readFileSync(path.join(DATA_DIR, name));
    files.push({ name: 'data/' + name, data: buf });
    const rows = parseCSV(buf.toString('utf8')).length - 1;
    manifest.push(`  data/${name}（${rows} 行）`);
  }
  manifest.push('', '说明：归档为快照（非实时同步）；字段口径见 docs/数据契约_v1.md，分析口径见 docs/分析口径说明_v1.md。');
  files.push({ name: 'MANIFEST.txt', data: Buffer.from(manifest.join('\r\n'), 'utf8') });
  const zipName = `业务流协作平台_归档_${stamp}.zip`;
  const zipPath = path.join(EXPORT_DIR, zipName);
  fs.writeFileSync(zipPath, buildZip(files));
  return { ok: true, archive: zipPath, files: files.map(f => `${f.name}（${f.data.length} 字节）`), note: '归档为快照，非实时同步；命名含日期时间，可追溯' };
}

/* ================= MCP 协议（JSON-RPC 2.0 over stdio，逐行 JSON） ================= */
const TOOLS = [
  {
    name: 'import_projects',
    description: '导入方向：批量导入客户/项目结构化数据到业务流协作平台（projects.csv）。每项必填 project_name、customer_name；可选 current_stage（1-9，默认 1）、status（active/escalated/completed，默认 active）。同名同客户自动跳过（幂等）。',
    inputSchema: {
      type: 'object',
      properties: {
        projects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              project_name: { type: 'string' },
              customer_name: { type: 'string' },
              current_stage: { type: 'string', description: '1-9，默认 1' },
              status: { type: 'string', enum: ['active', 'escalated', 'completed'] },
            },
            required: ['project_name', 'customer_name'],
          },
        },
      },
      required: ['projects'],
    },
  },
  {
    name: 'query_data',
    description: '导出方向：只读查询业务流协作平台的任一数据表（projects/stage_logs/role_stage_map/users/app_config），返回 JSON 行。limit 默认 50，上限 500。',
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string', enum: Object.keys(TABLES) },
        limit: { type: 'number' },
      },
      required: ['table'],
    },
  },
  {
    name: 'create_archive',
    description: '导出方向：生成批量归档包 ZIP（5 张 CSV 全量 + MANIFEST 追溯清单）到 exports/ 目录。归档为快照，不是实时同步。命名含日期时间，可追溯。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function dispatch(name, args) {
  if (name === 'import_projects') return toolImportProjects(args);
  if (name === 'query_data') return toolQueryData(args);
  if (name === 'create_archive') return toolCreateArchive();
  throw new Error('未知工具：' + name);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (line) handle(line);
  }
});
process.stdin.on('end', () => process.exit(0));

function handle(line) {
  let msg;
  try { msg = JSON.parse(line); } catch (e) { return; }
  if (!msg || msg.jsonrpc !== '2.0') return;
  // 通知：无 id，不回包
  if (msg.id === undefined || msg.id === null) return;

  let result, error = null;
  try {
    if (msg.method === 'initialize') {
      result = {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'business-flow-platform', version: '1.0.0' },
      };
    } else if (msg.method === 'tools/list') {
      result = { tools: TOOLS };
    } else if (msg.method === 'tools/call') {
      const out = dispatch(msg.params.name, msg.params.arguments);
      result = { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
    } else {
      error = { code: -32601, message: 'method not found: ' + msg.method };
    }
  } catch (e) {
    error = { code: -32000, message: e.message };
  }
  const resp = { jsonrpc: '2.0', id: msg.id };
  if (error) resp.error = error; else resp.result = result;
  process.stdout.write(JSON.stringify(resp) + '\n');
}

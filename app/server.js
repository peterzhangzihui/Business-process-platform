/**
 * 企业业务协作轻应用 —— 零依赖 Node 服务
 * 职责：托管静态页面 + 提供 CSV 读写 API
 * 写入纪律：单进程串行 + 同步写，天然保证「同一张 CSV 同一时刻只有一个写入路径」
 * 运行：node server.js   然后浏览器访问 http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;                                // app/
const DATA_DIR = path.join(__dirname, '..', 'data');   // ../data/
const PORT = process.env.PORT || 3000;

const T_PROJECTS = 'projects.csv';
const T_LOGS = 'stage_logs.csv';
const T_STAGES = 'role_stage_map.csv';
const T_USERS = 'users.csv';
const T_CONFIG = 'app_config.csv';

/* ================= CSV 工具（RFC4180 简化版） ================= */
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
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
  const text = fs.readFileSync(path.join(DATA_DIR, name), 'utf8');
  const raw = parseCSV(text);
  const header = raw[0] || [];
  const rows = raw.slice(1).map(r => {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] == null ? '' : r[i]; });
    return o;
  });
  return { header, rows };
}

function writeTable(name, table) {
  const rows = [table.header, ...table.rows.map(r => table.header.map(h => r[h] == null ? '' : r[h]))];
  fs.writeFileSync(path.join(DATA_DIR, name), toCSV(rows), 'utf8');
}

/* ================= 工具 ================= */
function nowStr() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ================= 初始化（幂等） ================= */
function initData() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

  const stageDefs = [
    ['1', '客户需求获取', '销售'],
    ['2', '现场需求对接与方案设计', '设计'],
    ['3', '方案确认', '设计;销售'],
    ['4', '签订合同', '销售;设计'],
    ['5', '物料采购', '采购'],
    ['6', '组织生产', '生产'],
    ['7', '安排配送', '配送'],
    ['8', '安装调试', '安装'],
    ['9', '结算', '财务'],
  ];
  if (!fs.existsSync(path.join(DATA_DIR, T_STAGES))) {
    writeTable(T_STAGES, {
      header: ['stage_no', 'stage_name', 'role', 'expected_hours', 'escalate_to'],
      rows: stageDefs.map(s => ({ stage_no: s[0], stage_name: s[1], role: s[2], expected_hours: '', escalate_to: '' }))
    });
  }
  if (!fs.existsSync(path.join(DATA_DIR, T_PROJECTS))) {
    writeTable(T_PROJECTS, {
      header: ['project_id', 'project_name', 'customer_name', 'current_stage', 'current_stage_name', 'status', 'escalated_to', 'return_count', 'stage_started_at', 'created_at', 'updated_at', 'completed_at'],
      rows: []
    });
  }
  if (!fs.existsSync(path.join(DATA_DIR, T_LOGS))) {
    writeTable(T_LOGS, {
      header: ['log_id', 'project_id', 'stage_no', 'stage_name', 'action_type', 'operator', 'output', 'document', 'deliverable', 'conclusion', 'remark', 'attachment', 'acted_at'],
      rows: []
    });
  }
  if (!fs.existsSync(path.join(DATA_DIR, T_USERS))) {
    writeTable(T_USERS, {
      header: ['user_id', 'user_name', 'role', 'is_admin', 'created_at'],
      rows: [
        { user_id: 'U001', user_name: '张工', role: '销售', is_admin: '是', created_at: nowStr() }
      ]
    });
  } else if (!readTable(T_USERS).header.includes('is_admin')) {
    // 迁移：补 is_admin 列；旧数据中 role='管理员' 拆为 is_admin='是'（岗位留空待分配）
    const t = readTable(T_USERS);
    const rows = t.rows.map(r => {
      const wasAdmin = String(r.role || '').trim() === '管理员';
      return { user_id: r.user_id, user_name: r.user_name, role: wasAdmin ? '' : (r.role || ''), is_admin: wasAdmin ? '是' : '否', created_at: r.created_at };
    });
    writeTable(T_USERS, { header: ['user_id', 'user_name', 'role', 'is_admin', 'created_at'], rows });
  }
  if (!fs.existsSync(path.join(DATA_DIR, T_CONFIG))) {
    writeTable(T_CONFIG, {
      header: ['key', 'value', 'updated_at'],
      rows: [
        { key: 'alert_enabled', value: 'on', updated_at: nowStr() },
        { key: 'admin_password', value: 'admin123', updated_at: nowStr() },
        { key: 'access_version', value: 'v2', updated_at: nowStr() }
      ]
    });
  } else {
    // 旧配置文件补种新增键（幂等，不覆盖已有值）
    const t = readTable(T_CONFIG);
    for (const [k, v] of [['admin_password', 'admin123'], ['access_version', 'v2']]) {
      if (!t.rows.find(r => r.key === k)) t.rows.push({ key: k, value: v, updated_at: nowStr() });
    }
    writeTable(T_CONFIG, t);
  }
}

/* ================= 业务 ================= */
function genProjectId() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  const prefix = `PRJ-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-`;
  const t = readTable(T_PROJECTS);
  const count = t.rows.filter(r => String(r.project_id).startsWith(prefix)).length;
  return prefix + String(count + 1).padStart(3, '0');
}

function genLogId(rows) { return 'L' + String(rows.length + 1).padStart(4, '0'); }

function getStages() { return readTable(T_STAGES).rows; }
function listProjects() { return readTable(T_PROJECTS).rows; }

/* ---------- 流程配置更新（管理设置，改后立即生效） ---------- */
function updateStage(body) {
  const stage_no = String(body.stage_no || '');
  const t = readTable(T_STAGES);
  const s = t.rows.find(r => r.stage_no === stage_no);
  if (!s) throw new Error('环节不存在：' + stage_no);
  if (body.stage_name !== undefined) s.stage_name = String(body.stage_name || '').trim();
  if (body.role !== undefined) s.role = String(body.role || '').trim();
  if (body.expected_hours !== undefined) s.expected_hours = String(body.expected_hours || '').trim();
  if (body.escalate_to !== undefined) s.escalate_to = String(body.escalate_to || '').trim();
  writeTable(T_STAGES, t);
  return s;
}

/* ---------- 用户与角色 ---------- */
function listUsers() { return readTable(T_USERS).rows; }
function genUserId(rows) { return 'U' + String(rows.length + 1).padStart(3, '0'); }

function addUser(body) {
  const user_name = String(body.user_name || '').trim();
  const role = String(body.role || '').trim();
  const is_admin = body.is_admin === '是' ? '是' : '否';
  if (!user_name) throw new Error('缺少用户姓名');
  if (!role) throw new Error('缺少岗位角色');
  const t = readTable(T_USERS);
  if (t.rows.some(r => r.user_name === user_name)) throw new Error('用户已存在：' + user_name);
  const row = { user_id: genUserId(t.rows), user_name, role, is_admin, created_at: nowStr() };
  t.rows.push(row);
  writeTable(T_USERS, t);
  return row;
}

function updateUserRole(body) {
  const user_id = String(body.user_id || '');
  const t = readTable(T_USERS);
  const u = t.rows.find(r => r.user_id === user_id);
  if (!u) throw new Error('用户不存在：' + user_id);
  if (body.role !== undefined) {
    const role = String(body.role).trim();
    if (!role) throw new Error('岗位角色不能为空');
    u.role = role;
  }
  if (body.is_admin !== undefined) u.is_admin = body.is_admin === '是' ? '是' : '否';
  writeTable(T_USERS, t);
  return u;
}

function deleteUser(body) {
  const user_id = String(body.user_id || '');
  const t = readTable(T_USERS);
  const idx = t.rows.findIndex(r => r.user_id === user_id);
  if (idx < 0) throw new Error('用户不存在：' + user_id);
  t.rows.splice(idx, 1);
  writeTable(T_USERS, t);
  return true;
}

function getProjectLogs(projectId) {
  return readTable(T_LOGS).rows.filter(r => r.project_id === projectId);
}

function createProject(body) {
  const project_name = String(body.project_name || '').trim();
  if (!project_name) throw new Error('缺少项目名称');
  const stages = getStages();
  const now = nowStr();
  const row = {
    project_id: genProjectId(),
    project_name,
    customer_name: String(body.customer_name || '').trim(),
    current_stage: '1',
    current_stage_name: stages[0] ? stages[0].stage_name : '',
    status: 'active',
    escalated_to: '',
    return_count: '0',
    stage_started_at: now,
    created_at: now,
    updated_at: now,
    completed_at: '',
  };
  const t = readTable(T_PROJECTS);
  t.rows.push(row);
  writeTable(T_PROJECTS, t);
  return row;
}

function advance(body) {
  const project_id = String(body.project_id || '');
  const operator = String(body.operator || '');
  const output = String(body.output || '');

  const pt = readTable(T_PROJECTS);
  const idx = pt.rows.findIndex(r => r.project_id === project_id);
  if (idx < 0) throw new Error('项目不存在：' + project_id);
  const p = pt.rows[idx];
  if (p.status === 'completed') throw new Error('项目已完成，无法推进');

  const stages = getStages();
  const cur = Number(p.current_stage);
  const curStage = stages.find(s => Number(s.stage_no) === cur);
  if (!curStage) throw new Error('当前环节配置缺失：' + cur);

  // 1) 追加日志（只追加，不修改旧行）
  const lt = readTable(T_LOGS);
  lt.rows.push({
    log_id: genLogId(lt.rows),
    project_id,
    stage_no: String(cur),
    stage_name: curStage.stage_name,
    action_type: 'complete',
    operator,
    output,
    document: String(body.document || ''),
    deliverable: String(body.deliverable || ''),
    conclusion: String(body.conclusion || ''),
    remark: String(body.remark || ''),
    attachment: String(body.attachment || ''),
    acted_at: nowStr(),
  });
  writeTable(T_LOGS, lt);

  // 2) 更新主表状态（只改状态字段，不写 output）
  const next = cur + 1;
  const nextStage = stages.find(s => Number(s.stage_no) === next);
  const now = nowStr();
  if (nextStage) {
    p.current_stage = String(next);
    p.current_stage_name = nextStage.stage_name;
    p.status = 'active';
    p.stage_started_at = now;
  } else {
    // 最后一步完成：current_stage 停在最后环节，status 标记完成
    p.status = 'completed';
    p.completed_at = now;
  }
  p.updated_at = now;
  writeTable(T_PROJECTS, pt);

  return { project: p, log_id: lt.rows[lt.rows.length - 1].log_id };
}

/* ---------- 升级 / 评审（手动触发） ---------- */
function escalate(body) {
  const project_id = String(body.project_id || '');
  const operator = String(body.operator || '');
  const pt = readTable(T_PROJECTS);
  const idx = pt.rows.findIndex(r => r.project_id === project_id);
  if (idx < 0) throw new Error('项目不存在：' + project_id);
  const p = pt.rows[idx];
  if (p.status !== 'active') throw new Error('仅进行中的项目可提交升级');

  const stages = getStages();
  const curStage = stages.find(s => Number(s.stage_no) === Number(p.current_stage));
  const target = String(body.escalate_to || '').trim() || String(curStage ? curStage.escalate_to : '').trim();
  if (!target) throw new Error('当前环节未配置升级目标角色，请先在管理设置里配置');

  const lt = readTable(T_LOGS);
  lt.rows.push({
    log_id: genLogId(lt.rows),
    project_id,
    stage_no: p.current_stage,
    stage_name: curStage ? curStage.stage_name : '',
    action_type: 'escalate',
    operator,
    output: String(body.output || ''),
    document: '', deliverable: '', conclusion: '',
    remark: '升级至：' + target,
    attachment: '',
    acted_at: nowStr(),
  });
  writeTable(T_LOGS, lt);

  const now = nowStr();
  p.status = 'escalated';
  p.escalated_to = target;
  p.updated_at = now;
  writeTable(T_PROJECTS, pt);

  return { project: p };
}

function review(body) {
  const project_id = String(body.project_id || '');
  const operator = String(body.operator || '');
  const action = body.action === 'return' ? 'return' : 'approve';
  const pt = readTable(T_PROJECTS);
  const idx = pt.rows.findIndex(r => r.project_id === project_id);
  if (idx < 0) throw new Error('项目不存在：' + project_id);
  const p = pt.rows[idx];
  if (p.status !== 'escalated') throw new Error('仅已升级的项目可评审');

  const stages = getStages();
  const curStage = stages.find(s => Number(s.stage_no) === Number(p.current_stage));

  const lt = readTable(T_LOGS);
  lt.rows.push({
    log_id: genLogId(lt.rows),
    project_id,
    stage_no: p.current_stage,
    stage_name: curStage ? curStage.stage_name : '',
    action_type: action,
    operator,
    output: String(body.output || ''),
    document: '', deliverable: '', conclusion: '',
    remark: action === 'return' ? '退回原环节' : '评审通过，继续流程',
    attachment: '',
    acted_at: nowStr(),
  });
  writeTable(T_LOGS, lt);

  const now = nowStr();
  p.status = 'active';
  if (action === 'return') p.return_count = String(Number(p.return_count || 0) + 1);
  p.escalated_to = '';
  p.updated_at = now;
  writeTable(T_PROJECTS, pt);

  return { project: p };
}

/* ---------- 全局配置（管理设置，键值对落盘） ---------- */
// 值为 ['a','b'] 表示枚举白名单；值为 'number' 表示正数校验
const CONFIG_KEYS = {
  alert_enabled: ['on', 'off'],   // 告警总开关
  alert_danger_ratio: 'number',   // 危险级：等待超过预期时长的 N 倍
  alert_return_count: 'number',   // 危险级：退回次数达到 N 次
  alert_default_hours: 'number',  // 环节未配置预期时长时的默认预期（小时）
  access_version: ['v1', 'v2', 'v3'], // 访客可用的最高版本（版本阶段控制）
};
// admin_password 不在 CONFIG_KEYS：只能经 /api/admin/password 修改，且 /api/config 永不返回它
function isAdmin(req, body) {
  const token = (req.headers['x-admin-token'] || (body && body.admin_token) || '').trim();
  const pwd = getConfig('admin_password', '');
  return pwd !== '' && token === pwd;
}
function getConfig(key, def) {
  try {
    const row = readTable(T_CONFIG).rows.find(r => r.key === key);
    return row && row.value !== '' ? row.value : def;
  } catch (e) { return def; }
}
function getNumConfig(key, def) {
  const n = Number(getConfig(key, ''));
  return isFinite(n) && n > 0 ? n : def;
}
function setConfig(key, value) {
  if (!CONFIG_KEYS[key]) throw new Error('不支持的配置键：' + key);
  if (CONFIG_KEYS[key] === 'number') {
    const n = Number(value);
    if (!isFinite(n) || n <= 0) throw new Error('非法配置值：' + value + '（须为正数）');
    value = String(n);
  } else if (!CONFIG_KEYS[key].includes(value)) {
    throw new Error('非法配置值：' + value + '（可选：' + CONFIG_KEYS[key].join('/') + '）');
  }
  const t = readTable(T_CONFIG);
  const row = t.rows.find(r => r.key === key);
  if (row) { row.value = value; row.updated_at = nowStr(); }
  else t.rows.push({ key, value, updated_at: nowStr() });
  writeTable(T_CONFIG, t);
  return { key, value };
}

/* ---------- 超时告警（只读计算，不写 CSV；阈值由管理员在告警设置中配置） ---------- */
// 规则：active 项目当前环节等待 > expected_hours（未配置用 alert_default_hours，默认 48h）为超时（橙），
// 超预期 alert_danger_ratio 倍（默认 2）或退回次数达 alert_return_count（默认 2）为危险（红）；
// escalated 项目列为待关注（蓝）。
const ALERT_DEFAULTS = { danger_ratio: 2, return_count: 2, default_hours: 48 };
function hoursSince(t) {
  const d = new Date(String(t).replace(/-/g, '/'));
  if (isNaN(d.getTime())) return null;
  return (Date.now() - d.getTime()) / 3600000;
}

function computeAlerts() {
  const now = nowStr();
  const enabled = getConfig('alert_enabled', 'on') === 'on';
  if (!enabled) return { enabled: false, scanned_at: now, count: 0, alerts: [] };
  const dangerRatio = getNumConfig('alert_danger_ratio', ALERT_DEFAULTS.danger_ratio);
  const returnTh = getNumConfig('alert_return_count', ALERT_DEFAULTS.return_count);
  const defHours = getNumConfig('alert_default_hours', ALERT_DEFAULTS.default_hours);
  const stages = getStages();
  const alerts = [];
  for (const p of listProjects()) {
    if (p.status === 'completed') continue;
    const stage = stages.find(s => Number(s.stage_no) === Number(p.current_stage));
    const expectH = Number(stage && stage.expected_hours) > 0 ? Number(stage.expected_hours) : defHours;
    const waited = hoursSince(p.stage_started_at);
    const base = {
      project_id: p.project_id,
      project_name: p.project_name,
      current_stage: p.current_stage,
      stage_name: p.current_stage_name || (stage ? stage.stage_name : ''),
      expected_hours: expectH,
      waited_hours: waited == null ? '' : Number(waited.toFixed(1)),
    };
    if (p.status === 'escalated') {
      alerts.push({ ...base, level: 'info', type: 'escalated', message: '已升级待评审（升级至 ' + (p.escalated_to || '—') + '）' });
    }
    if (Number(p.return_count || 0) >= returnTh) {
      alerts.push({ ...base, level: 'danger', type: 'repeat_return', message: '退回次数已达 ' + p.return_count + ' 次（阈值 ' + returnTh + '），建议人工介入' });
    }
    if (p.status === 'active' && waited != null && waited > expectH) {
      const severe = waited > expectH * dangerRatio;
      alerts.push({
        ...base, level: severe ? 'danger' : 'warn', type: 'timeout',
        message: '当前环节已等待 ' + Number(waited.toFixed(1)) + ' 小时，超过预期 ' + expectH + ' 小时' + (severe ? '的 ' + dangerRatio + ' 倍' : ''),
      });
    }
  }
  return { enabled: true, scanned_at: now, count: alerts.length, alerts, rules: { danger_ratio: dangerRatio, return_count: returnTh, default_hours: defHours } };
}

// 进程内定时检测（每 10 分钟）：结果写服务日志作留痕；企微外推暂缓后，此日志即告警留痕
function runAlertScan(trigger) {
  try {
    const result = computeAlerts();
    if (!result.enabled) return; // 管理员关闭时，定时扫描静默跳过
    if (result.count > 0) {
      console.log('[' + result.scanned_at + '] 超时检测（' + trigger + '）：' + result.count + ' 条待关注');
      result.alerts.forEach(a => console.log('  - [' + a.level + '] ' + a.project_id + ' ' + a.project_name + '：' + a.message));
    }
  } catch (e) {
    console.error('超时检测失败：' + e);
  }
}

/* ---------- 分析看板（只读统计，全部由 stage_logs.csv / projects.csv 派生，不另立事实源） ---------- */
// 口径：
// 环节耗时 = 上一环节完成时间 → 本环节完成时间 的间隔（首环节从项目创建时间起算）；
//   按日志时间顺序逐条推进，退回后同一环节再次完成也按顺序各计一次；进行中环节不计入。
// 超时 = 耗时 > 该环节预期时长（role_stage_map 未配置时用 alert_default_hours，默认 48h）。
// 退回率 / 升级率 = 该环节 return / escalate 日志数 ÷ 该环节完成次数。
function parseTs(t) {
  const d = new Date(String(t).replace(/-/g, '/'));
  return isNaN(d.getTime()) ? null : d.getTime();
}
function round1(n) { return isFinite(n) ? Math.round(n * 10) / 10 : null; }
function round2(n) { return isFinite(n) ? Math.round(n * 100) / 100 : null; }

function computeAnalytics(days) {
  const generated_at = nowStr();
  const daysN = Number(days) > 0 ? Number(days) : 0;
  const cutoff = daysN > 0 ? Date.now() - daysN * 86400000 : null;
  const logsAll = readTable(T_LOGS).rows;
  const logs = cutoff == null ? logsAll : logsAll.filter(l => { const t = parseTs(l.acted_at); return t != null && t >= cutoff; });
  const projectsAll = listProjects();
  const projects = cutoff == null ? projectsAll : projectsAll.filter(p => { const t = parseTs(p.created_at); return t != null && t >= cutoff; });
  const stages = getStages();
  const defHours = getNumConfig('alert_default_hours', 48);
  const expectMap = {};
  stages.forEach(s => { expectMap[String(Number(s.stage_no))] = Number(s.expected_hours) > 0 ? Number(s.expected_hours) : defHours; });

  // 逐项目按日志时间顺序推环节耗时
  const byProject = {};
  for (const l of logs) (byProject[l.project_id] = byProject[l.project_id] || []).push(l);

  const stageAgg = {}; // stage_no -> { durs:[], timeouts, returns, escalates, approves }
  const roleAgg = {};  // operator -> { completes, sum, timeouts }
  for (const p of projects) {
    const ls = (byProject[p.project_id] || []).slice()
      .sort((a, b) => (parseTs(a.acted_at) || 0) - (parseTs(b.acted_at) || 0));
    let prev = parseTs(p.created_at);
    for (const l of ls) {
      const t = parseTs(l.acted_at);
      if (t == null) continue;
      const no = String(Number(l.stage_no) || 0);
      if (!stageAgg[no]) stageAgg[no] = { durs: [], timeouts: 0, returns: 0, escalates: 0, approves: 0 };
      if (l.action_type === 'return') stageAgg[no].returns++;
      else if (l.action_type === 'escalate') stageAgg[no].escalates++;
      else if (l.action_type === 'approve') stageAgg[no].approves++;
      else if (l.action_type === 'complete' && prev != null) {
        const h = (t - prev) / 3600000;
        if (h >= 0) {
          stageAgg[no].durs.push(h);
          const ra = roleAgg[l.operator || '（未记录）'] = roleAgg[l.operator || '（未记录）'] || { completes: 0, sum: 0, timeouts: 0 };
          ra.completes++; ra.sum += h;
          if (h > (expectMap[no] || defHours)) { stageAgg[no].timeouts++; ra.timeouts++; }
        }
      }
      prev = t;
    }
  }

  const stageRows = stages.map(s => {
    const no = String(Number(s.stage_no));
    const a = stageAgg[no] || { durs: [], timeouts: 0, returns: 0, escalates: 0, approves: 0 };
    const durs = a.durs.slice().sort((x, y) => x - y);
    const n = durs.length;
    const avg = n ? durs.reduce((x, y) => x + y, 0) / n : null;
    const p90 = n ? durs[Math.max(0, Math.ceil(n * 0.9) - 1)] : null;
    const max = n ? durs[n - 1] : null;
    const expected = expectMap[no] || defHours;
    return {
      stage_no: Number(s.stage_no), stage_name: s.stage_name, expected_hours: expected,
      completes: n, avg_hours: round2(avg), p90_hours: round2(p90), max_hours: round2(max),
      timeouts: a.timeouts, timeout_rate: n ? round1(a.timeouts / n * 100) : null,
      returns: a.returns, return_rate: n ? round1(a.returns / n * 100) : null,
      escalates: a.escalates, escalate_rate: n ? round1(a.escalates / n * 100) : null,
    };
  });

  const completed = projects.filter(p => p.status === 'completed');
  const cycles = completed.map(p => {
    const a = parseTs(p.created_at), b = parseTs(p.completed_at);
    return a != null && b != null && b >= a ? (b - a) / 3600000 : null;
  }).filter(x => x != null);
  const kpi = {
    projects_total: projects.length,
    active: projects.filter(p => p.status === 'active').length,
    escalated: projects.filter(p => p.status === 'escalated').length,
    completed: completed.length,
    avg_cycle_hours: cycles.length ? round2(cycles.reduce((x, y) => x + y, 0) / cycles.length) : null,
    returns_total: logs.filter(l => l.action_type === 'return').length,
    escalates_total: logs.filter(l => l.action_type === 'escalate').length,
    logs_total: logs.length,
  };
  const roles = Object.keys(roleAgg).map(k => {
    const r = roleAgg[k];
    return { operator: k, completes: r.completes, avg_hours: round2(r.sum / r.completes), timeouts: r.timeouts };
  }).sort((a, b) => b.completes - a.completes);
  return { generated_at, days: daysN, kpi, stages: stageRows, roles };
}

/* ================= HTTP ================= */
function sendJSON(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(new Error('请求体 JSON 解析失败')); } });
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/stages') {
    return sendJSON(res, 200, { ok: true, data: getStages() });
  }
  if (req.method === 'GET' && pathname === '/api/projects') {
    return sendJSON(res, 200, { ok: true, data: listProjects() });
  }
  if (req.method === 'GET' && pathname.startsWith('/api/projects/')) {
    const id = decodeURIComponent(pathname.slice('/api/projects/'.length));
    const pt = readTable(T_PROJECTS);
    const p = pt.rows.find(r => r.project_id === id);
    if (!p) return sendJSON(res, 404, { ok: false, error: '项目不存在' });
    return sendJSON(res, 200, { ok: true, data: { project: p, logs: getProjectLogs(id), stages: getStages() } });
  }
  if (req.method === 'POST' && pathname === '/api/projects') {
    const row = createProject(await readBody(req));
    return sendJSON(res, 200, { ok: true, data: row });
  }
  if (req.method === 'POST' && pathname === '/api/advance') {
    const result = advance(await readBody(req));
    return sendJSON(res, 200, { ok: true, data: result });
  }
  if (req.method === 'POST' && pathname === '/api/stages/update') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    const row = updateStage(body);
    return sendJSON(res, 200, { ok: true, data: row });
  }
  if (req.method === 'POST' && pathname === '/api/escalate') {
    const result = escalate(await readBody(req));
    return sendJSON(res, 200, { ok: true, data: result });
  }
  if (req.method === 'POST' && pathname === '/api/review') {
    const result = review(await readBody(req));
    return sendJSON(res, 200, { ok: true, data: result });
  }
  if (req.method === 'GET' && pathname === '/api/users') {
    return sendJSON(res, 200, { ok: true, data: listUsers() });
  }
  if (req.method === 'GET' && pathname === '/api/alerts') {
    return sendJSON(res, 200, { ok: true, data: computeAlerts() });
  }
  if (req.method === 'GET' && pathname === '/api/analytics') {
    const days = new URL(req.url, 'http://localhost').searchParams.get('days') || 0;
    return sendJSON(res, 200, { ok: true, data: computeAnalytics(days) });
  }
  if (req.method === 'GET' && pathname === '/api/public-info') {
    // 公开只读：访客可用的版本上限（不含任何敏感配置）
    return sendJSON(res, 200, { ok: true, data: { access_version: getConfig('access_version', 'v2') } });
  }
  if (req.method === 'POST' && pathname === '/api/admin/login') {
    const body = await readBody(req);
    if (isAdmin(req, body)) return sendJSON(res, 200, { ok: true, data: { role: 'admin' } });
    return sendJSON(res, 200, { ok: false, error: '管理员口令错误' });
  }
  if (req.method === 'POST' && pathname === '/api/admin/password') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    const np = String(body.new_password || '').trim();
    if (np.length < 4) return sendJSON(res, 200, { ok: false, error: '新口令至少 4 位' });
    const t = readTable(T_CONFIG);
    const row = t.rows.find(r => r.key === 'admin_password');
    if (row) { row.value = np; row.updated_at = nowStr(); } else t.rows.push({ key: 'admin_password', value: np, updated_at: nowStr() });
    writeTable(T_CONFIG, t);
    return sendJSON(res, 200, { ok: true, data: { changed: true } });
  }
  if (req.method === 'GET' && pathname === '/api/config') {
    if (!isAdmin(req)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    // 永不返回口令本身
    return sendJSON(res, 200, { ok: true, data: readTable(T_CONFIG).rows.filter(r => r.key !== 'admin_password') });
  }
  if (req.method === 'POST' && pathname === '/api/config/update') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    if (body.key === 'admin_password') return sendJSON(res, 200, { ok: false, error: '口令请经 /api/admin/password 修改' });
    const row = setConfig(String(body.key || ''), String(body.value || ''));
    return sendJSON(res, 200, { ok: true, data: row });
  }
  if (req.method === 'POST' && pathname === '/api/users') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    const row = addUser(body);
    return sendJSON(res, 200, { ok: true, data: row });
  }
  if (req.method === 'POST' && pathname === '/api/users/update') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    const row = updateUserRole(body);
    return sendJSON(res, 200, { ok: true, data: row });
  }
  if (req.method === 'POST' && pathname === '/api/users/delete') {
    const body = await readBody(req);
    if (!isAdmin(req, body)) return sendJSON(res, 200, { ok: false, error: '需管理员身份' });
    await deleteUser(body);
    return sendJSON(res, 200, { ok: true, data: true });
  }
  return sendJSON(res, 404, { ok: false, error: '接口不存在：' + pathname });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.join(ROOT, rel);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 Not Found');
  }
  const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml' }[path.extname(full)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' });
  res.end(fs.readFileSync(full));
}

initData();

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/')) await handleApi(req, res, pathname);
    else serveStatic(res, pathname);
  } catch (e) {
    sendJSON(res, 500, { ok: false, error: String(e && e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log('业务协作轻应用已启动：http://localhost:' + PORT);
  runAlertScan('启动');
  setInterval(() => runAlertScan('定时'), 10 * 60 * 1000); // 每 10 分钟
});

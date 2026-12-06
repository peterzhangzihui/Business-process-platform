/* 业务流协作平台 —— 前端逻辑 */
let stages = [];
let projects = [];
let users = [];
let currentProjectId = null;
let currentView = 'overview';

const ROLE_LIST = ['销售', '设计', '采购', '生产', '配送', '安装', '财务'];
// ROLE_LIST_ADMIN 仅用于「升级评审对象」下拉：升级给管理层 = 岗位角色 或 系统管理员
const ROLE_LIST_ADMIN = ROLE_LIST.concat(['管理员']);
// 系统管理员与岗位角色是两个概念：岗位角色决定负责哪些环节；is_admin 是系统权限开关，不用下拉互斥选择
function currentUserId() { return $('roleSelect').value; }
function currentUser() { return users.find(u => u.user_id === currentUserId()) || null; }
function currentRole() {
  const u = currentUser();
  if (u) return u.role || '（未分配岗位）';
  return $('roleSelect').value; // 兼容旧演示选项
}

const VIEW_TITLES = { overview: '概览', workbench: '项目工作台', todo: '我的待办', admin: '管理设置', analytics: '分析看板', account: '账号信息' };

/* ---------- 版本演示切换 ---------- */
const VERSIONS = {
  v1: { label: '阶段一 v1.0', badge: '基础版' },
  v2: { label: '阶段二 v2.0', badge: '专业版' },
  v3: { label: '阶段三 v3.0 预览', badge: '旗舰版' },
};
let currentVersion = localStorage.getItem('demoVersion') || 'v2';

/* ---------- 版本上限（管理员在管理设置中设定，对所有人生效） ---------- */
const V_ORDER = ['v1', 'v2', 'v3'];
let versionCeiling = 'v2';
function clampVersion(v) { return V_ORDER.indexOf(v) > V_ORDER.indexOf(versionCeiling) ? versionCeiling : v; }
async function loadPublicInfo() {
  try { versionCeiling = (await api('/api/public-info')).access_version || 'v2'; } catch (e) { /* 保持默认 */ }
}
function refreshVersionSelect() {
  const sel = $('versionSelect');
  Array.prototype.forEach.call(sel.options, o => {
    o.disabled = V_ORDER.indexOf(o.value) > V_ORDER.indexOf(versionCeiling);
    if (o.disabled) o.textContent = VERSIONS[o.value].label + '（未开放）';
    else o.textContent = VERSIONS[o.value].label;
  });
}

function applyVersion(v) {
  v = clampVersion(v);
  currentVersion = v;
  localStorage.setItem('demoVersion', v);
  document.body.dataset.version = v;
  renderExportSelect();
  refreshVersionSelect();
  // 低版本不含的视图，若正在看则退回概览
  if ((v === 'v1' && (currentView === 'admin' || currentView === 'analytics')) ||
      (v === 'v2' && currentView === 'analytics')) {
    switchView('overview');
  }
  // 顶栏版本徽标
  $('versionBadge').textContent = VERSIONS[v].badge;
}

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let adminToken = sessionStorage.getItem('adminToken') || '';
async function api(path, opts) {
  opts = opts || {};
  opts.headers = Object.assign({}, opts.headers, adminToken ? { 'x-admin-token': adminToken } : {});
  const res = await fetch(path, opts);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || '请求失败');
  return json.data;
}

/* ---------- CSV 导出（浏览器端生成） ---------- */
function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function downloadCSV(filename, header, rows) {
  const lines = [header.join(',')].concat(rows.map(r => header.map(h => csvCell(r[h])).join(',')));
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}
function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}
function exportProjects() {
  const header = ['project_id', 'project_name', 'customer_name', 'current_stage', 'current_stage_name', 'status', 'created_at', 'updated_at', 'completed_at'];
  downloadCSV('项目列表_' + stamp() + '.csv', header, projects);
}
function exportLogs(project, logs) {
  const header = ['log_id', 'stage_no', 'stage_name', 'action_type', 'operator', 'output', 'document', 'deliverable', 'conclusion', 'remark', 'attachment', 'acted_at'];
  downloadCSV(project.project_id + '_流转记录_' + stamp() + '.csv', header, logs);
}

/* ---------- Excel / Word 导出（浏览器端生成，零依赖） ---------- */
function downloadFile(filename, content, mime) {
  const blob = new Blob(['\ufeff' + content], { type: mime + ';charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}
function exportExcel() {
  // HTML table 包装为 .xls，Excel/WPS 可直接打开
  const th = ['项目编号', '项目名称', '甲方', '当前环节', '环节名称', '状态', '升级目标', '退回次数', '环节开始时间', '创建时间', '最近更新', '完成时间'];
  const keys = ['project_id', 'project_name', 'customer_name', 'current_stage', 'current_stage_name', 'status', 'escalated_to', 'return_count', 'stage_started_at', 'created_at', 'updated_at', 'completed_at'];
  const statusTxt = { active: '进行中', completed: '已完成', escalated: '已升级' };
  const rows = projects.map(p => '<tr>' + keys.map(k => '<td style="vnd.ms-excel.numberformat:@">' + esc(p[k] == null ? '' : (k === 'status' ? (statusTxt[p.status] || p.status) : p[k])) + '</td>').join('') + '</tr>').join('');
  const html = '<html><head><meta charset="UTF-8"></head><body><table border="1"><tr>' +
    th.map(h => '<th style="background:#0052D9;color:#fff;">' + h + '</th>').join('') + '</tr>' + rows + '</table></body></html>';
  downloadFile('项目列表_' + stamp() + '.xls', html, 'application/vnd.ms-excel');
}
function exportWord(project, logs) {
  // HTML 包装为 .doc，Word/WPS 可直接打开；按时间线导出单个项目完整流转记录
  const ACT = { complete: '已完成', escalate: '提交升级', approve: '评审通过', return: '退回' };
  const items = logs.map(l =>
    '<div style="margin:0 0 16px;border-left:3px solid #0052D9;padding-left:12px;">' +
    '<div style="font-size:15px;font-weight:bold;">环节 ' + esc(l.stage_no) + ' · ' + esc(l.stage_name) + '（' + (ACT[l.action_type] || l.action_type) + '）</div>' +
    '<div style="color:#666;font-size:12px;margin:4px 0;">操作人：' + esc(l.operator || '—') + '　时间：' + esc(l.acted_at) + '</div>' +
    (l.output ? '<div>完成内容：' + esc(l.output) + '</div>' : '') +
    (l.document ? '<div>文字文档：' + esc(l.document) + '</div>' : '') +
    (l.deliverable ? '<div>核心产物：' + esc(l.deliverable) + '</div>' : '') +
    (l.conclusion ? '<div>核心结论：' + esc(l.conclusion) + '</div>' : '') +
    (l.remark ? '<div>备注：' + esc(l.remark) + '</div>' : '') +
    (l.attachment ? '<div>附件：' + esc(l.attachment) + '</div>' : '') +
    '</div>').join('');
  const html = '<html><head><meta charset="UTF-8"></head><body>' +
    '<h1 style="font-size:22px;">' + esc(project.project_name) + ' · 流转记录</h1>' +
    '<p style="color:#666;">项目编号：' + esc(project.project_id) +
    (project.customer_name ? '　甲方：' + esc(project.customer_name) : '') +
    '　状态：' + (project.status === 'completed' ? '已完成' : project.status === 'escalated' ? '已升级' : '进行中') +
    '　导出时间：' + new Date().toLocaleString('zh-CN') + '</p><hr>' + items + '</body></html>';
  downloadFile(project.project_id + '_流转记录_' + stamp() + '.doc', html, 'application/msword');
}

/* ---------- 超时计算（页面内语义标签） ---------- */
function waitInfo(project) {
  if (!project.stage_started_at || project.status === 'completed') return null;
  const start = new Date(String(project.stage_started_at).replace('-', '/'));
  if (isNaN(start.getTime())) return null;
  const waitedH = (Date.now() - start.getTime()) / 3600000;
  const s = stages.find(x => Number(x.stage_no) === Number(project.current_stage));
  const expectH = Number(s && s.expected_hours) > 0 ? Number(s.expected_hours) : 48; // 未配置默认 48h
  if (waitedH < expectH) return { hours: waitedH, level: 'ok', expectH };
  if (waitedH < expectH * 2) return { hours: waitedH, level: 'warn', expectH };
  return { hours: waitedH, level: 'danger', expectH };
}
function waitTag(project) {
  const w = waitInfo(project);
  if (!w) return '';
  const h = w.hours >= 1 ? w.hours.toFixed(1) + ' 小时' : Math.max(1, Math.round(w.hours * 60)) + ' 分钟';
  if (w.level === 'ok') return '<span class="wait-tag ok">已等待 ' + h + '</span>';
  const cls = w.level === 'warn' ? 'warn' : 'danger';
  return '<span class="wait-tag ' + cls + '">已等待 ' + h + ' · 超时（预期 ' + w.expectH + 'h）</span>';
}

function showError(msg) {
  const bar = $('errorBar');
  bar.innerHTML = msg ? '<div class="error">' + esc(msg) + '</div>' : '';
}

/* ================= 数据加载 ================= */
async function loadStages() { stages = await api('/api/stages'); }
async function loadProjects() { projects = await api('/api/projects'); }
async function loadUsers() { users = await api('/api/users'); }

/* ================= 视图切换 ================= */
function switchView(view) {
  currentView = view;
  document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  ['overview', 'workbench', 'todo', 'analytics', 'admin', 'account'].forEach(v => {
    $('view-' + v).style.display = v === view ? '' : 'none';
  });
  $('pageTitle').textContent = VIEW_TITLES[view];
  showError('');
  if (view === 'overview') { renderFlow(); renderAlerts(); }
  if (view === 'workbench') { renderWorkbench(); if (currentProjectId) openProject(currentProjectId); }
  if (view === 'todo') renderTodo();
  if (view === 'analytics') renderAnalytics();
  if (view === 'admin') enterAdminView();
}

/* ---------- 管理设置：全员可见（只读），管理员口令解锁编辑 ---------- */
function enterAdminView() {
  const isAdmin = !!adminToken;
  $('adminGate').style.display = isAdmin ? 'none' : '';
  $('adminBody').style.display = '';
  $('adminBody').classList.toggle('ro', !isAdmin);
  $('btnAdminLogout').style.display = isAdmin ? '' : 'none';
  $('pwdPanel').style.display = isAdmin ? '' : 'none';
  if (!isAdmin) $('adminPwdInput').value = '';
  renderAdmin();
  renderVersionControl();
  if (!isAdmin) setTimeout(() => $('adminPwdInput').focus(), 0);
}
$('btnAdminLogin').addEventListener('click', async () => {
  const pwd = $('adminPwdInput').value;
  if (!pwd) { showError('请输入管理员口令'); return; }
  try {
    await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_token: pwd }) })
      .then(r => r.json()).then(j => { if (!j.ok) throw new Error(j.error || '口令错误'); });
    adminToken = pwd;
    sessionStorage.setItem('adminToken', pwd);
    showError('');
    enterAdminView();
  } catch (e) { showError(e.message); }
});
$('adminPwdInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnAdminLogin').click(); });
$('btnAdminLogout').addEventListener('click', () => {
  adminToken = '';
  sessionStorage.removeItem('adminToken');
  enterAdminView();
});
$('btnChangePwd').addEventListener('click', async () => {
  const np = $('newAdminPwd').value.trim();
  if (np.length < 4) { showError('新口令至少 4 位'); return; }
  try {
    await api('/api/admin/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ admin_token: adminToken, new_password: np }) });
    adminToken = np;
    sessionStorage.setItem('adminToken', np);
    $('newAdminPwd').value = '';
    showError('管理员口令已修改，本次会话已自动续用新口令');
  } catch (e) { showError(e.message); }
});

/* ---------- 版本控制（管理设置） ---------- */
async function renderVersionControl() {
  const el = $('versionControlBody');
  try {
    const rows = await api('/api/config');
    const cur = (rows.find(r => r.key === 'access_version') || {}).value || versionCeiling;
    el.innerHTML =
      '<div class="alert-config-row">' +
      '<div class="alert-config-info"><b>访客可用最高版本</b><span class="alert-config-state on">' + (VERSIONS[cur] ? VERSIONS[cur].badge : cur) + '</span>' +
      '<span class="muted">　低于上限的版本访客可自行切换</span></div>' +
      '<select id="ceilSelect" class="cell-input" style="width:200px;height:34px;">' +
      V_ORDER.map(v => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + VERSIONS[v].label + '</option>').join('') +
      '</select>' +
      '<button class="btn primary sm" id="btnSaveCeil">保存</button>' +
      '</div>' +
      '<div class="hint" style="margin-top:10px;">设为「基础版」时，升级评审、超时告警等阶段二及以上功能对所有人隐藏（含导航入口与顶栏切换项）；设回专业版即刻恢复。</div>';
    $('btnSaveCeil').addEventListener('click', async () => {
      try {
        await api('/api/config/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'access_version', value: $('ceilSelect').value }) });
        await loadPublicInfo();
        if (V_ORDER.indexOf(currentVersion) > V_ORDER.indexOf(versionCeiling)) {
          applyVersion(versionCeiling);
          $('versionSelect').value = currentVersion;
        } else {
          refreshVersionSelect();
        }
        showError('');
        renderVersionControl();
      } catch (e) { showError(e.message); }
    });
  } catch (e) { el.innerHTML = '<div class="alert-empty">加载失败：' + esc(e.message) + '</div>'; }
}

document.querySelectorAll('.nav-item').forEach(a => a.addEventListener('click', () => switchView(a.dataset.view)));
// 账号信息入口：左下角用户卡 / 顶栏头像
$('sidebarUser').addEventListener('click', () => switchView('account'));
document.querySelector('.tb-avatar').addEventListener('click', () => switchView('account'));

/* ================= 概览 ================= */
function renderFlow() {
  $('flowContainer').innerHTML = stages.map((s, i) => {
    return (i > 0 ? '<div class="flow-arrow">→</div>' : '') +
      '<div class="flow-step"><div class="f-num">' + s.stage_no + '</div><div class="f-name">' + esc(s.stage_name) + '</div></div>';
  }).join('');
}

/* ---------- 超时告警卡片（服务端 /api/alerts 实时计算） ---------- */
let lastAlerts = [];
async function renderAlerts() {
  const body = $('alertBody');
  try {
    const data = await api('/api/alerts');
    if (data.enabled === false) {
      lastAlerts = [];
      $('alertSummary').textContent = '';
      body.innerHTML = '<div class="alert-empty">超时告警已由管理员关闭，如需开启请到「管理设置 → 告警设置」。</div>';
      return;
    }
    lastAlerts = data.alerts || [];
    const cnt = { danger: 0, warn: 0, info: 0 };
    lastAlerts.forEach(a => { cnt[a.level] = (cnt[a.level] || 0) + 1; });
    const cntTxt = [
      cnt.danger ? '<span class="wait-tag danger">危险 ' + cnt.danger + '</span>' : '',
      cnt.warn ? '<span class="wait-tag warn">超时 ' + cnt.warn + '</span>' : '',
      cnt.info ? '<span class="wait-tag ok">待关注 ' + cnt.info + '</span>' : '',
    ].filter(Boolean).join(' ');
    $('alertSummary').innerHTML = (cntTxt ? cntTxt + '　' : '') + '<span style="color:var(--text-2,#5A6B8C);">检测时间 ' + data.scanned_at + '</span>';
    if (!lastAlerts.length) {
      body.innerHTML = '<div class="alert-empty">暂无超时与待关注项，全部环节正常推进。</div>';
      return;
    }
    const LV = { danger: '危险', warn: '超时', info: '待关注' };
    body.innerHTML = lastAlerts.map(a =>
      '<div class="alert-item lv-' + a.level + '">' +
      '<span class="alert-badge">' + (LV[a.level] || a.level) + '</span>' +
      '<div class="alert-main"><b>' + esc(a.project_name) + '</b><span class="alert-sub">环节 ' + esc(a.current_stage) + ' · ' + esc(a.stage_name) + '</span></div>' +
      '<div class="alert-msg">' + esc(a.message) + '</div>' +
      '</div>').join('');
  } catch (e) {
    body.innerHTML = '<div class="alert-empty">告警加载失败：' + esc(e.message) + '</div>';
  }
}
function exportAlerts() {
  const header = ['project_id', 'project_name', 'current_stage', 'stage_name', 'type', 'level', 'message', 'waited_hours', 'expected_hours', 'scanned_at'];
  const rows = lastAlerts.map(a => ({ ...a, scanned_at: ($('alertSummary').textContent.match(/检测时间 (.+)$/) || ['', ''])[1] }));
  downloadCSV('超时告警清单_' + stamp() + '.csv', header, rows);
}
$('btnExportAlerts').addEventListener('click', exportAlerts);

/* ---------- 管理设置：告警开关 + 级别图例 + 规则配置 ---------- */
const ALERT_RULE_DEFS = [
  { key: 'alert_default_hours', label: '默认预期时长（小时）', def: 48, min: 1, desc: '环节未单独配置预期时长时，按此值判断是否超时' },
  { key: 'alert_danger_ratio', label: '危险倍数', def: 2, min: 1, desc: '等待时间超过预期时长的 N 倍，告警升为危险级' },
  { key: 'alert_return_count', label: '退回次数阈值', def: 2, min: 1, desc: '项目退回次数达到 N 次，直接列为危险级' },
];
const ALERT_LEGEND = [
  { cls: 'danger', name: '危险', color: '#D54941', cond: '超时且超过「默认预期时长 × 危险倍数」，或退回次数达到阈值' },
  { cls: 'warn', name: '超时', color: '#E37318', cond: '当前环节等待时间超过该环节预期时长（未达危险倍数）' },
  { cls: 'info', name: '待关注', color: '#2875FF', cond: '项目已升级、等待评审中' },
];
async function renderAlertConfig() {
  try {
    const [rows, alertData] = await Promise.all([api('/api/config'), api('/api/alerts')]);
    const cfg = k => (rows.find(r => r.key === k) || {}).value || '';
    const enabled = cfg('alert_enabled') !== 'off';
    const updated = (rows.find(r => r.key === 'alert_enabled') || {}).updated_at || '';
    const ruleOf = d => ({ val: cfg(d.key) || String(d.def), isDefault: !cfg(d.key) });

    // 1) 开关行
    let html =
      '<div class="alert-config-row">' +
      '<div class="alert-config-info"><b>超时告警检测</b><span class="alert-config-state ' + (enabled ? 'on' : 'off') + '">' + (enabled ? '已开启' : '已关闭') + '</span>' +
      (updated ? '<span class="muted">　最近变更 ' + esc(updated) + '</span>' : '') + '</div>' +
      '<button class="btn sm ' + (enabled ? 'btn-del' : 'primary') + '" id="btnAlertToggle">' + (enabled ? '关闭告警' : '开启告警') + '</button>' +
      '</div>' +
      '<div class="hint" style="margin-top:10px;">开启后：服务端每 10 分钟检测一次，概览页对所有角色展示告警卡片，可导出告警清单；关闭后：所有角色不再看到告警，后台检测静默跳过。</div>';

    // 2) 级别图例：颜色 + 触发条件（条件文字随规则值实时变化）
    if (alertData.enabled !== false && alertData.rules) {
      const r = alertData.rules;
      html += '<div class="alert-legend">' +
        '<div class="legend-title">告警级别说明</div>' +
        ALERT_LEGEND.map(l =>
          '<div class="legend-row"><span class="lg-dot" style="background:' + l.color + ';"></span>' +
          '<div class="legend-text"><b style="color:' + l.color + ';">' + l.name + '</b>' +
          '<span>' + esc(l.cond
            .replace('「默认预期时长 × 危险倍数」', r.default_hours + ' 小时 × ' + r.danger_ratio + ' 倍')
            .replace('预期时长', '预期时长（环节未配置时 ' + r.default_hours + ' 小时）')
            .replace('达到阈值', '达到 ' + r.return_count + ' 次')) + '</span></div></div>'
        ).join('') + '</div>';
    }

    // 3) 规则设置表单
    html += '<div class="legend-title" style="margin-top:16px;">告警规则设置</div><div class="alert-rule-form">' +
      ALERT_RULE_DEFS.map(d => {
        const rv = ruleOf(d);
        return '<div class="rule-field"><label>' + esc(d.label) + (rv.isDefault ? '<span class="muted">（默认）</span>' : '') + '</label>' +
          '<input type="number" min="' + d.min + '" step="any" id="rule_' + d.key + '" value="' + esc(rv.val) + '">' +
          '<span class="rule-desc">' + esc(d.desc) + '</span></div>';
      }).join('') +
      '<div class="rule-actions"><button class="btn primary sm" id="btnSaveRules">保存规则</button>' +
      '<button class="btn sm" id="btnResetRules">恢复默认</button><span class="rule-tip" id="ruleTip"></span></div></div>';

    $('alertConfigBody').innerHTML = html;

    $('btnAlertToggle').addEventListener('click', async () => {
      try {
        await api('/api/config/update', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: 'alert_enabled', value: enabled ? 'off' : 'on' })
        });
        renderAlertConfig();
      } catch (e) { showError(e.message); }
    });

    const saveRules = async (useDefault) => {
      const tip = $('ruleTip');
      try {
        for (const d of ALERT_RULE_DEFS) {
          const v = useDefault ? String(d.def) : $('rule_' + d.key).value.trim();
          await api('/api/config/update', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: d.key, value: v })
          });
        }
        tip.textContent = '已保存，对新检测即时生效';
        tip.style.color = '#1B8A3F';
        renderAlertConfig();
      } catch (e) {
        tip.textContent = e.message;
        tip.style.color = '#D54941';
      }
    };
    $('btnSaveRules').addEventListener('click', () => saveRules(false));
    $('btnResetRules').addEventListener('click', () => saveRules(true));
  } catch (e) {
    $('alertConfigBody').innerHTML = '<div class="alert-empty">配置加载失败：' + esc(e.message) + '</div>';
  }
}

/* ================= 工作台 ================= */
function renderWorkbench() {
  const el = $('wbLeftList');
  if (!projects.length) {
    el.innerHTML = '<div class="list-empty">暂无项目，点击「+ 新建」开始</div>';
  } else {
    el.innerHTML = projects.map(p => {
      const badge = p.status === 'completed'
        ? '<span class="badge completed">已完成</span>'
        : '<span class="badge active">进行中</span>';
      return '<div class="proj-card' + (p.project_id === currentProjectId ? ' active' : '') + '" data-id="' + p.project_id + '">' +
        '<div class="pc-head">' +
          '<div class="pc-main">' +
            '<div class="pc-name">' + esc(p.project_name) + '</div>' +
            '<div class="pc-meta"><span>' + esc(p.project_id) + '</span><span>·</span><span>' + esc(p.current_stage_name || '—') + '</span></div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' + badge + '<span class="pc-arrow">›</span></div>' +
        '</div>' +
      '</div>';
    }).join('');
    el.querySelectorAll('.proj-card').forEach(c => c.addEventListener('click', () => {
      currentProjectId = c.dataset.id;
      openProject(c.dataset.id);
      renderWorkbench();
    }));
  }
  if (!currentProjectId) $('wbRight').innerHTML = '<div class="panel"><div class="panel-body"><div class="list-empty">点击左侧项目查看流程进度与流转记录</div></div></div>';
}

function openProject(id) {
  api('/api/projects/' + encodeURIComponent(id)).then(({ project, logs }) => renderDetail(project, logs)).catch(e => showError(e.message));
}

function renderStageBar(project) {
  const cur = Number(project.current_stage);
  const isCompleted = project.status === 'completed';
  return stages.map(s => {
    const n = Number(s.stage_no);
    let cls = '';
    if (isCompleted) cls = 'done';
    else if (n < cur) cls = 'done';
    else if (n === cur) cls = 'current';
    const num = (isCompleted || n < cur) ? '✓' : n;
    return '<div class="stage-chip ' + cls + '"><span class="num">' + num + '</span>' + esc(s.stage_name) + '</div>';
  }).join('');
}

const ACT_LABEL = { complete: '已完成', escalate: '提交升级', approve: '评审通过', return: '退回' };

function renderTimeline(logs) {
  if (!logs.length) return '<div class="hint">暂无流转记录</div>';
  return logs.map(l => {
    const isComplete = l.action_type === 'complete';
    const kvs = [];
    if (l.output) kvs.push('<div class="tl-kv"><span class="tl-k">' + (isComplete ? '完成内容' : '处理意见') + '</span><span class="tl-v">' + esc(l.output) + '</span></div>');
    if (l.document) kvs.push('<div class="tl-kv"><span class="tl-k">文字文档</span><span class="tl-v">' + esc(l.document) + '</span></div>');
    if (l.deliverable) kvs.push('<div class="tl-kv"><span class="tl-k">核心产物</span><span class="tl-v">' + esc(l.deliverable) + '</span></div>');
    if (l.conclusion) kvs.push('<div class="tl-kv"><span class="tl-k">核心结论</span><span class="tl-v">' + esc(l.conclusion) + '</span></div>');
    if (l.remark) kvs.push('<div class="tl-kv"><span class="tl-k">备注</span><span class="tl-v">' + esc(l.remark) + '</span></div>');
    if (l.attachment) kvs.push('<div class="tl-kv"><span class="tl-k">附件</span><span class="tl-v">' + esc(l.attachment) + '</span></div>');
    return '<div class="tl-item">' +
      '<div class="tl-head">环节 ' + l.stage_no + ' · ' + esc(l.stage_name) + '<span class="tl-act">' + (ACT_LABEL[l.action_type] || l.action_type) + '</span></div>' +
      '<div class="tl-meta">操作人：' + esc(l.operator || '—') + '<span class="sep">·</span>时间：' + esc(l.acted_at) + '</div>' +
      '<div class="tl-body">' + kvs.join('') + '</div>' +
    '</div>';
  }).join('');
}

function renderDetail(project, logs) {
  const isCompleted = project.status === 'completed';
  const isEscalated = project.status === 'escalated';
  const cur = Number(project.current_stage);
  const curStage = stages.find(s => Number(s.stage_no) === cur);

  const badge = isCompleted ? '<span class="badge completed">已完成</span>'
    : isEscalated ? '<span class="badge escalated">已升级</span>'
    : '<span class="badge active">进行中</span>';

  let html = '<div class="panel"><div class="panel-head"><h2>' + esc(project.project_name) + '</h2>' +
    '<div style="display:flex;align-items:center;gap:8px;">' + badge +
    '<select class="export-select" id="exportDetailSelect"></select></div>' +
    '</div><div class="panel-body">' +
    '<div class="tl-meta" style="margin:0 0 12px;">' +
    '项目编号：<span style="font-family:Consolas,monospace;">' + esc(project.project_id) + '</span>' +
    (project.customer_name ? '<span class="sep">·</span>甲方：' + esc(project.customer_name) : '') +
    '<span class="sep">·</span>创建时间：' + esc(project.created_at) +
    (Number(project.return_count) > 0 ? '<span class="sep">·</span>退回次数：' + esc(project.return_count) : '') +
    '</div>' +
    '<div style="margin:0 0 12px;">' + waitTag(project) + '</div>' +
    '<div class="section-title">流程进度</div>' +
    '<div class="stage-bar">' + renderStageBar(project) + '</div>' +
    '</div></div>';

  if (isEscalated) {
    if (currentVersion === 'v1') {
      html += '<div class="panel"><div class="panel-head"><h2>升级评审</h2></div><div class="panel-body">' +
        '<div class="hint">该项目已升级至「' + esc(project.escalated_to) + '」。<b>升级评审为阶段二（专业版）功能</b>，当前演示版本不可操作——切换到阶段二及以上版本后，可在此执行评审通过 / 退回。</div>' +
        '</div></div>';
    } else {
      html += '<div class="panel"><div class="panel-head"><h2>升级评审</h2><span class="sub">已升级至：' + esc(project.escalated_to) + ' · 当前环节：' + esc(curStage ? curStage.stage_name : '') + '</span></div>' +
        '<div class="panel-body">' +
        '<div class="field"><label>评审意见<i class="tip" data-tip="对被升级事项的处理意见">!</i></label><textarea id="fReview" placeholder="选填"></textarea></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn primary" id="btnApprove">评审通过（继续流程）</button><button class="btn" id="btnReturn">退回原角色</button></div>' +
        '</div></div>';
    }
  } else if (!isCompleted) {
    html += '<div class="panel"><div class="panel-head"><h2>当前环节 · ' + esc(curStage ? curStage.stage_name : '') + '</h2><span class="sub">完成人：' + esc(currentRole()) + '</span></div>' +
      '<div class="panel-body">' +
      '<div class="field"><label>完成内容<span class="req">*</span><i class="tip" data-tip="本环节具体做了什么、进展如何，是必填项">!</i></label><textarea id="fOutput" placeholder="本环节完成的具体内容"></textarea></div>' +
      '<div class="field"><label>文字文档<i class="tip" data-tip="本环节提交的文字说明 / 文档要点">!</i></label><input type="text" id="fDocument" placeholder="选填"></div>' +
      '<div class="field"><label>核心产物<i class="tip" data-tip="本环节产出的关键成果，如方案、合同、采购单、验收单">!</i></label><input type="text" id="fDeliverable" placeholder="选填"></div>' +
      '<div class="field"><label>核心结论<i class="tip" data-tip="本环节得出的关键判断或结论">!</i></label><textarea id="fConclusion" placeholder="选填" style="min-height:56px;"></textarea></div>' +
      '<div class="field"><label>备注<i class="tip" data-tip="其他补充信息">!</i></label><input type="text" id="fRemark" placeholder="选填"></div>' +
      '<div class="field"><label>附件<i class="tip" data-tip="附件文件名，多个用分号分隔；正式文件上传后续支持">!</i></label><input type="text" id="fAttachment" placeholder="选填"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
      '<button class="btn primary" id="btnAdvance">完成并推进到下一环节</button>' +
      '<button class="btn feat-v2" id="btnEscalate">提交升级</button>' + waitTag(project) + '</div>' +
      '</div></div>';
  }

  html += '<div class="panel"><div class="panel-head"><h2>流转记录</h2><span class="sub">共 ' + logs.length + ' 条</span></div>' +
    '<div class="panel-body"><div class="timeline">' + renderTimeline(logs) + '</div></div></div>';

  $('wbRight').innerHTML = html;

  // 详情导出入口：默认 Word（阶段二起可用），低版本仅 CSV
  const detailSel = $('exportDetailSelect');
  const detailOpts = currentVersion === 'v1'
    ? [['csv', '导出 CSV']]
    : [['word', '导出 Word'], ['csv', '导出 CSV']];
  detailSel.innerHTML = detailOpts.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
  detailSel.addEventListener('change', () => {
    const v = detailSel.value;
    detailSel.selectedIndex = 0;
    if (v === 'word') exportWord(project, logs);
    if (v === 'csv') exportLogs(project, logs);
  });

  if (isEscalated) {
    if (currentVersion !== 'v1') {
      $('btnApprove').addEventListener('click', () => doReview('approve'));
      $('btnReturn').addEventListener('click', () => doReview('return'));
    }
  } else if (!isCompleted) {
    $('btnAdvance').addEventListener('click', doAdvance);
    if (currentVersion !== 'v1') $('btnEscalate').addEventListener('click', doEscalate);
  }
}

async function doAdvance() {
  const output = $('fOutput').value.trim();
  if (!output) { showError('请填写「完成内容」'); return; }
  if (!currentProjectId) { showError('未选择项目'); return; }
  try {
    showError('');
    await api('/api/advance', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: currentProjectId,
        operator: currentRole(),
        output,
        document: $('fDocument').value.trim(),
        deliverable: $('fDeliverable').value.trim(),
        conclusion: $('fConclusion').value.trim(),
        remark: $('fRemark').value.trim(),
        attachment: $('fAttachment').value.trim(),
      })
    });
    await loadProjects();
    renderWorkbench();
    openProject(currentProjectId);
  } catch (e) { showError(e.message); }
}

async function doEscalate() {
  if (!currentProjectId) { showError('未选择项目'); return; }
  try {
    showError('');
    await api('/api/escalate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_id: currentProjectId, operator: currentRole() })
    });
    await loadProjects();
    renderWorkbench();
    openProject(currentProjectId);
  } catch (e) { showError(e.message); }
}

async function doReview(action) {
  if (!currentProjectId) { showError('未选择项目'); return; }
  try {
    showError('');
    await api('/api/review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_id: currentProjectId, operator: currentRole(), action, output: $('fReview').value.trim() })
    });
    await loadProjects();
    renderWorkbench();
    openProject(currentProjectId);
  } catch (e) { showError(e.message); }
}

/* ================= 分析看板（阶段三） ================= */
let lastAnalytics = null;

function fmtH(h) {
  if (h == null || !isFinite(h)) return '—';
  if (h >= 1) return h.toFixed(1) + ' 小时';
  if (h >= 1 / 60) return Math.round(h * 60) + ' 分钟';
  return '&lt;1 分钟';
}

async function renderAnalytics() {
  const range = $('anaRange').value;
  try {
    const data = await api('/api/analytics' + (range === 'all' ? '' : '?days=' + range));
    lastAnalytics = data;
    renderAnalyticsData(data);
  } catch (e) {
    ['anaKpi', 'anaStageChart', 'anaStageTable', 'anaRoleTable'].forEach(id => {
      $(id).innerHTML = '<div class="alert-empty">加载失败：' + esc(e.message) + '</div>';
    });
  }
}

function renderAnalyticsData(d) {
  const rangeTxt = d.days > 0 ? '近 ' + d.days + ' 天' : '全部时间';
  $('anaSub').textContent = rangeTxt + ' · 共 ' + d.kpi.logs_total + ' 条日志 · 统计时间 ' + d.generated_at;

  // KPI 卡
  const k = d.kpi;
  const kpiDef = [
    ['项目总数', k.projects_total, ''],
    ['进行中', k.active, ''],
    ['已升级', k.escalated, k.escalated > 0 ? 'warn' : ''],
    ['已完成', k.completed, ''],
    ['平均交付周期', fmtH(k.avg_cycle_hours), 'txt'],
    ['退回总次数', k.returns_total, k.returns_total > 0 ? 'warn' : ''],
    ['升级总次数', k.escalates_total, ''],
  ];
  $('anaKpi').innerHTML = kpiDef.map(x =>
    '<div class="kpi' + (x[2] ? ' ' + x[2] : '') + '"><div class="k-label">' + x[0] + '</div><div class="k-value">' + x[1] + '</div></div>'
  ).join('');

  // 环节耗时条形图（平均耗时，纯 CSS，宽度相对最大值）
  const maxAvg = Math.max.apply(null, d.stages.map(s => s.avg_hours || 0).concat([0]));
  $('anaStageChart').innerHTML = d.stages.map(s => {
    const w = maxAvg > 0 && s.avg_hours != null ? Math.max(2, Math.round(s.avg_hours / maxAvg * 100)) : 0;
    return '<div class="ana-row">' +
      '<div class="ana-stage">' + s.stage_no + ' · ' + esc(s.stage_name) + '</div>' +
      '<div class="ana-bar-wrap">' + (w ? '<div class="ana-bar" style="width:' + w + '%;"></div>' : '') + '</div>' +
      '<div class="ana-val">平均 ' + fmtH(s.avg_hours) + ' · P90 ' + fmtH(s.p90_hours) + '</div>' +
      '</div>';
  }).join('');

  // 异常率明细表
  const ratePill = (n, denom) => {
    if (!denom) return '<span class="muted">—</span>';
    const pct = Math.round(n / denom * 1000) / 10;
    const cls = pct <= 0 ? 'r0' : pct < 20 ? 'r-ok' : pct < 50 ? 'r-warn' : 'r-danger';
    return '<div class="rate-cell"><div class="rate-bar ' + cls + '" style="width:' + Math.min(100, pct) + '%;"></div><span>' + pct + '%（' + n + ' 次）</span></div>';
  };
  $('anaStageTable').innerHTML = '<div class="table-scroll"><table class="table"><thead><tr>' +
    '<th>环节</th><th>完成次数</th><th>平均耗时</th><th>预期(h)</th><th>超时率</th><th>退回率</th><th>升级率</th>' +
    '</tr></thead><tbody>' +
    d.stages.map(s => '<tr>' +
      '<td>' + s.stage_no + ' · ' + esc(s.stage_name) + '</td>' +
      '<td>' + s.completes + '</td>' +
      '<td>' + fmtH(s.avg_hours) + '</td>' +
      '<td>' + s.expected_hours + '</td>' +
      '<td>' + ratePill(s.timeouts, s.completes) + '</td>' +
      '<td>' + ratePill(s.returns, s.completes) + '</td>' +
      '<td>' + ratePill(s.escalates, s.completes) + '</td>' +
      '</tr>').join('') +
    '</tbody></table></div>';

  // 角色负载表
  $('anaRoleTable').innerHTML = d.roles.length
    ? '<div class="table-scroll"><table class="table"><thead><tr><th>完成人</th><th>完成次数</th><th>平均耗时</th><th>超时次数</th></tr></thead><tbody>' +
      d.roles.map(r => '<tr><td>' + esc(r.operator) + '</td><td>' + r.completes + '</td><td>' + fmtH(r.avg_hours) + '</td><td>' + r.timeouts + '</td></tr>').join('') +
      '</tbody></table></div>'
    : '<div class="alert-empty">所选时间范围内暂无完成记录</div>';
}

function exportAnalytics() {
  if (!lastAnalytics) { showError('暂无分析数据可导出'); return; }
  const header = ['stage_no', 'stage_name', 'completes', 'avg_hours', 'p90_hours', 'max_hours', 'expected_hours', 'timeouts', 'timeout_rate', 'returns', 'return_rate', 'escalates', 'escalate_rate'];
  downloadCSV('分析看板_环节统计_' + stamp() + '.csv', header, lastAnalytics.stages);
}
$('anaRange').addEventListener('change', renderAnalytics);
$('btnAnaExport').addEventListener('click', exportAnalytics);

/* ================= 待办 ================= */
function stageRoles(s) { return (s && s.role) ? s.role.split(';').map(x => x.trim()).filter(Boolean) : []; }
function isStageOwner(s, role) { return stageRoles(s).includes(role); }
function leadRole(s) { const r = stageRoles(s); return r.length ? r[0] : ''; }

function renderTodo() {
  const role = currentRole();
  const active = projects.filter(p => p.status === 'active' || p.status === 'escalated');
  const mine = active.filter(p => {
    if (p.status === 'escalated') return p.escalated_to === role;
    const s = stages.find(x => Number(x.stage_no) === Number(p.current_stage));
    return s && isStageOwner(s, role);
  });
  $('todoSub').textContent = '当前角色：' + role + ' · 待我处理 ' + mine.length + ' 项';
  $('todoBadge').textContent = mine.length;
  $('todoBadge').style.display = mine.length ? '' : 'none';

  if (!active.length) {
    $('todoList').innerHTML = '<div class="list-empty">暂无进行中的项目</div>';
    return;
  }
  $('todoList').innerHTML = active.map(p => {
    const isEscalated = p.status === 'escalated';
    const s = stages.find(x => Number(x.stage_no) === Number(p.current_stage));
    const isMine = isEscalated ? p.escalated_to === role : (s && isStageOwner(s, role));
    const roles = stageRoles(s);
    const owner = roles.length ? roles.join(' · ') : '待分配';
    const tag = isEscalated
      ? (isMine ? '<span class="badge escalated">待评审</span>' : '<span class="badge gray">升级待处理</span>')
      : (isMine ? '<span class="badge active">待我处理</span>' : '<span class="badge gray">' + esc(owner) + ' 处理中</span>');
    const meta = isEscalated ? '升级至：' + esc(p.escalated_to) + ' · 环节：' + esc(p.current_stage_name || '—') : '当前环节：' + esc(p.current_stage_name || '—');
    return '<div class="list-item" style="padding:14px 0;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
      '<div><div style="font-weight:600;">' + esc(p.project_name) + '</div><div class="tl-meta" style="margin:4px 0 0;">' + meta + '</div><div style="margin-top:6px;">' + waitTag(p) + '</div></div>' +
      '<div style="display:flex;align-items:center;gap:8px;">' + tag + '<button class="btn sm" data-goto="' + p.project_id + '">查看</button></div>' +
      '</div>';
  }).join('');
  $('todoList').querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => {
    currentProjectId = b.dataset.goto;
    switchView('workbench');
  }));
}

/* ================= 管理 ================= */
function roleBadges(s) {
  const roles = stageRoles(s);
  if (!roles.length) return '<span class="badge gray">待分配</span>';
  return roles.map((r, i) => '<span class="badge ' + (i === 0 ? 'active' : 'gray') + '">' + esc(r) + (i === 0 && roles.length > 1 ? '（主导）' : '') + '</span>').join(' ');
}

function renderAdmin() {
  $('adminTable').innerHTML = '<div class="table-scroll"><table class="table"><thead><tr>' +
    '<th>环节</th><th>环节名称</th><th>负责角色</th><th>预期耗时(h)</th><th>升级目标</th><th>操作</th>' +
    '</tr></thead><tbody>' +
    stages.map(s => {
      return '<tr data-stage="' + s.stage_no + '">' +
        '<td>' + s.stage_no + '</td>' +
        '<td><input class="cell-input st-name" value="' + esc(s.stage_name) + '"></td>' +
        '<td><input class="cell-input st-role" value="' + esc(s.role) + '" placeholder="多角色用分号分隔"></td>' +
        '<td><input class="cell-input st-hours" value="' + esc(s.expected_hours) + '" style="width:72px;" placeholder="如 24"></td>' +
        '<td><select class="cell-input st-esc">' + escOptions(s.escalate_to) + '</select></td>' +
        '<td><button class="btn sm st-save">保存</button></td>' +
        '</tr>';
    }).join('') +
    '</tbody></table></div>';
  renderUserTable();
  renderAlertConfig();

  $('adminTable').querySelectorAll('.st-save').forEach(btn => btn.addEventListener('click', async () => {
    const tr = btn.closest('tr');
    const payload = {
      stage_no: tr.dataset.stage,
      stage_name: tr.querySelector('.st-name').value.trim(),
      role: tr.querySelector('.st-role').value.trim(),
      expected_hours: tr.querySelector('.st-hours').value.trim(),
      escalate_to: tr.querySelector('.st-esc').value,
    };
    try {
      showError('');
      await api('/api/stages/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      await loadStages();
      renderAdmin();
    } catch (e) { showError(e.message); }
  }));
}

function roleOptions(selected) {
  // 无岗位时如实显示「（未分配）」，不默认显示第一个岗位角色
  const list = selected ? ROLE_LIST : [''].concat(ROLE_LIST);
  return list.map(r => '<option value="' + r + '"' + (r === selected ? ' selected' : '') + '>' + (r || '（未分配）') + '</option>').join('');
}

function escOptions(selected) {
  return ['', ...ROLE_LIST_ADMIN].map(r => '<option value="' + r + '"' + (r === selected ? ' selected' : '') + '>' + (r || '（无）') + '</option>').join('');
}

function renderUserTable() {
  const el = $('userTable');
  if (!users.length) {
    el.innerHTML = '<div class="list-empty">暂无用户，请添加</div>';
    return;
  }
  el.innerHTML = '<div class="table-scroll"><table class="table"><thead><tr>' +
    '<th>编号</th><th>姓名</th><th>岗位角色</th><th>系统管理员</th><th>创建时间</th><th>操作</th>' +
    '</tr></thead><tbody>' +
    users.map(u => '<tr>' +
      '<td>' + esc(u.user_id) + '</td>' +
      '<td>' + esc(u.user_name) + '</td>' +
      '<td><select class="role-cell" data-id="' + esc(u.user_id) + '">' + roleOptions(u.role) + '</select></td>' +
      '<td><select class="admin-cell" data-id="' + esc(u.user_id) + '">' +
        '<option value="否"' + (u.is_admin !== '是' ? ' selected' : '') + '>否</option>' +
        '<option value="是"' + (u.is_admin === '是' ? ' selected' : '') + '>是</option>' +
      '</select></td>' +
      '<td class="muted">' + esc(u.created_at) + '</td>' +
      '<td><button class="btn sm st-save-role" data-id="' + esc(u.user_id) + '">保存</button> <button class="btn sm btn-del" data-id="' + esc(u.user_id) + '">删除</button></td>' +
      '</tr>').join('') +
    '</tbody></table></div>';

  el.querySelectorAll('.st-save-role').forEach(b => b.addEventListener('click', async () => {
    const tr = b.closest('tr');
    const role = tr.querySelector('.role-cell').value;
    const is_admin = tr.querySelector('.admin-cell').value;
    try {
      await api('/api/users/update', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: b.dataset.id, role, is_admin })
      });
      await loadUsers();
      renderUserTable();
      renderRoleSwitch();
      syncRole();
    } catch (e) { showError(e.message); }
  }));

  el.querySelectorAll('.btn-del').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('确认删除该用户？')) return;
    try {
      await api('/api/users/delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: b.dataset.id })
      });
      await loadUsers();
      renderUserTable();
      renderRoleSwitch();
      syncRole();
    } catch (e) { showError(e.message); }
  }));
}

/* ================= 账号 ================= */
/* ---------- 顶栏演示身份：从用户表选人（岗位 + 系统管理员随人走） ---------- */
function renderRoleSwitch() {
  if (!users.length) return;
  $('roleSelect').innerHTML = users.map(u =>
    '<option value="' + esc(u.user_id) + '">' + esc(u.user_name) + '（' + esc(u.role || '未分配岗位') + (u.is_admin === '是' ? ' · 管理员' : '') + '）</option>'
  ).join('');
  const saved = users.find(u => u.user_id === localStorage.getItem('demoUser'));
  $('roleSelect').value = (saved || users[0]).user_id;
}

function syncRole() {
  const u = currentUser();
  const role = currentRole();
  const isAdmin = u && u.is_admin === '是';
  $('sbName').textContent = u ? u.user_name : '演示用户';
  $('sbAvatar').textContent = u ? u.user_name.slice(0, 1) : '演';
  $('sbRole').textContent = isAdmin ? role + ' · 系统管理员' : role;
  $('accRole').textContent = role;
  $('accRoleBadge').textContent = isAdmin ? role + ' · 管理员' : role;
  if (currentView === 'todo') renderTodo();
  if (currentView === 'workbench' && currentProjectId) openProject(currentProjectId);
}

/* ================= 交互 ================= */
$('btnNew').addEventListener('click', () => { $('newForm').style.display = $('newForm').style.display === 'none' ? '' : 'none'; });
/* 列表导出入口：默认 Excel（阶段二起可用），低版本仅 CSV */
function renderExportSelect() {
  const sel = $('exportSelect');
  const opts = currentVersion === 'v1'
    ? [['csv', '导出 CSV']]
    : [['excel', '导出 Excel'], ['csv', '导出 CSV']];
  sel.innerHTML = opts.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
}
$('exportSelect').addEventListener('change', () => {
  const v = $('exportSelect').value;
  $('exportSelect').selectedIndex = 0;
  if (!projects.length) { showError('暂无项目可导出'); return; }
  if (v === 'excel') exportExcel();
  if (v === 'csv') exportProjects();
});
$('btnCancel').addEventListener('click', () => { $('newForm').style.display = 'none'; });

$('btnCreate').addEventListener('click', async () => {
  const project_name = $('newName').value.trim();
  const customer_name = $('newCustomer').value.trim();
  if (!project_name) { showError('请填写项目名称'); return; }
  try {
    showError('');
    const p = await api('/api/projects', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project_name, customer_name })
    });
    $('newName').value = ''; $('newCustomer').value = '';
    $('newForm').style.display = 'none';
    currentProjectId = p.project_id;
    await loadProjects();
    renderWorkbench();
    openProject(currentProjectId);
  } catch (e) { showError(e.message); }
});

$('roleSelect').addEventListener('change', () => {
  localStorage.setItem('demoUser', $('roleSelect').value);
  syncRole();
});

/* ---------- 版本切换 ---------- */
$('versionSelect').value = currentVersion;
$('versionSelect').addEventListener('change', () => {
  applyVersion($('versionSelect').value);
  // 视图内动态内容按版本重渲染
  if (currentView === 'workbench') { renderWorkbench(); if (currentProjectId) openProject(currentProjectId); }
  if (currentView === 'todo') renderTodo();
});

/* ---------- 手机预览（桌面端查看手机视口效果） ---------- */
$('btnMobilePreview').addEventListener('click', () => {
  $('mobileFrame').src = location.origin + location.pathname;
  $('mobilePreview').style.display = 'flex';
});
$('btnCloseMobile').addEventListener('click', () => {
  $('mobilePreview').style.display = 'none';
  $('mobileFrame').src = 'about:blank';
});
$('mobilePreview').addEventListener('click', e => {
  if (e.target === $('mobilePreview')) {
    $('mobilePreview').style.display = 'none';
    $('mobileFrame').src = 'about:blank';
  }
});

/* ---------- 用户管理 ---------- */
$('newUserRole').innerHTML = roleOptions('销售');
$('btnAddUser').addEventListener('click', async () => {
  const user_name = $('newUserName').value.trim();
  const role = $('newUserRole').value;
  if (!user_name) { showError('请填写用户姓名'); return; }
  try {
    showError('');
    await api('/api/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_name, role })
    });
    $('newUserName').value = '';
    await loadUsers();
    renderUserTable();
    renderRoleSwitch();
    syncRole();
  } catch (e) { showError(e.message); }
});

/* ---------- 可拖拽分隔条（左中右比例调整） ---------- */
function initResizer(handleId, targetSel, min, max) {
  const handle = $(handleId);
  const target = document.querySelector(targetSel);
  if (!handle || !target) return;
  handle.addEventListener('mousedown', e => {
    e.preventDefault();
    handle.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const startX = e.clientX;
    const startW = target.getBoundingClientRect().width;
    function move(ev) {
      const w = Math.min(max, Math.max(min, startW + (ev.clientX - startX)));
      target.style.width = w + 'px';
      target.style.flexBasis = w + 'px';
    }
    function up() {
      handle.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    }
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}
initResizer('resizerSidebar', '.sidebar', 160, 420);
initResizer('resizerWb', '.wb-left', 240, 640);

/* ================= 启动 ================= */
(async function init() {
  try {
    await loadPublicInfo();
    currentVersion = clampVersion(localStorage.getItem('demoVersion') || 'v2');
    applyVersion(currentVersion);
    $('versionSelect').value = currentVersion;
    showError('');
    await loadStages();
    await loadProjects();
    await loadUsers();
    renderRoleSwitch();
    renderFlow();
    renderAlerts();
    renderWorkbench();
    syncRole();
  } catch (e) { showError(e.message); }
})();

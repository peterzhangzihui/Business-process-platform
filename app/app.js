/* 业务流协作平台 —— 前端逻辑 */
let stages = [];
let projects = [];
let users = [];
let currentProjectId = null;
let currentView = 'overview';

const ROLE_LIST = ['销售', '设计', '采购', '生产', '配送', '安装', '财务'];
const ROLE_LIST_ADMIN = ROLE_LIST.concat(['管理员']);

const VIEW_TITLES = { overview: '概览', workbench: '项目工作台', todo: '我的待办', admin: '管理设置', account: '账号信息' };

function $(id) { return document.getElementById(id); }
function currentRole() { return $('roleSelect').value; }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function api(path, opts) {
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
  ['overview', 'workbench', 'todo', 'admin', 'account'].forEach(v => {
    $('view-' + v).style.display = v === view ? '' : 'none';
  });
  $('pageTitle').textContent = VIEW_TITLES[view];
  showError('');
  if (view === 'overview') renderFlow();
  if (view === 'workbench') { renderWorkbench(); if (currentProjectId) openProject(currentProjectId); }
  if (view === 'todo') renderTodo();
  if (view === 'admin') renderAdmin();
}

document.querySelectorAll('.nav-item').forEach(a => a.addEventListener('click', () => switchView(a.dataset.view)));

/* ================= 概览 ================= */
function renderFlow() {
  $('flowContainer').innerHTML = stages.map((s, i) => {
    return (i > 0 ? '<div class="flow-arrow">→</div>' : '') +
      '<div class="flow-step"><div class="f-num">' + s.stage_no + '</div><div class="f-name">' + esc(s.stage_name) + '</div></div>';
  }).join('');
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

function renderTimeline(logs) {
  if (!logs.length) return '<div class="hint">暂无流转记录</div>';
  return logs.map(l => {
    const kvs = [];
    if (l.output) kvs.push('<div class="tl-kv"><span class="tl-k">完成内容</span><span class="tl-v">' + esc(l.output) + '</span></div>');
    if (l.document) kvs.push('<div class="tl-kv"><span class="tl-k">文字文档</span><span class="tl-v">' + esc(l.document) + '</span></div>');
    if (l.deliverable) kvs.push('<div class="tl-kv"><span class="tl-k">核心产物</span><span class="tl-v">' + esc(l.deliverable) + '</span></div>');
    if (l.conclusion) kvs.push('<div class="tl-kv"><span class="tl-k">核心结论</span><span class="tl-v">' + esc(l.conclusion) + '</span></div>');
    if (l.remark) kvs.push('<div class="tl-kv"><span class="tl-k">备注</span><span class="tl-v">' + esc(l.remark) + '</span></div>');
    if (l.attachment) kvs.push('<div class="tl-kv"><span class="tl-k">附件</span><span class="tl-v">' + esc(l.attachment) + '</span></div>');
    return '<div class="tl-item">' +
      '<div class="tl-head">环节 ' + l.stage_no + ' · ' + esc(l.stage_name) + '<span class="tl-act">' + (l.action_type === 'complete' ? '已完成' : l.action_type) + '</span></div>' +
      '<div class="tl-meta">完成人：' + esc(l.operator || '—') + '<span class="sep">·</span>完成时间：' + esc(l.acted_at) + '</div>' +
      '<div class="tl-body">' + kvs.join('') + '</div>' +
    '</div>';
  }).join('');
}

function renderDetail(project, logs) {
  const isCompleted = project.status === 'completed';
  const cur = Number(project.current_stage);
  const curStage = stages.find(s => Number(s.stage_no) === cur);

  let html = '<div class="panel"><div class="panel-head"><h2>' + esc(project.project_name) + '</h2>' +
    '<div style="display:flex;align-items:center;gap:8px;">' +
    (isCompleted ? '<span class="badge completed">已完成</span>' : '<span class="badge active">进行中</span>') +
    '<button class="btn sm" id="btnExportLog">导出流转记录</button></div>' +
    '</div><div class="panel-body">' +
    '<div class="tl-meta" style="margin:0 0 12px;">' +
    '项目编号：<span style="font-family:Consolas,monospace;">' + esc(project.project_id) + '</span>' +
    (project.customer_name ? '<span class="sep">·</span>甲方：' + esc(project.customer_name) : '') +
    '<span class="sep">·</span>创建时间：' + esc(project.created_at) +
    '</div>' +
    '<div class="section-title">流程进度</div>' +
    '<div class="stage-bar">' + renderStageBar(project) + '</div>' +
    '</div></div>';

  if (!isCompleted) {
    html += '<div class="panel"><div class="panel-head"><h2>当前环节 · ' + esc(curStage ? curStage.stage_name : '') + '</h2><span class="sub">完成人：' + esc(currentRole()) + '</span></div>' +
      '<div class="panel-body">' +
      '<div class="field"><label>完成内容<span class="req">*</span><i class="tip" data-tip="本环节具体做了什么、进展如何，是必填项">!</i></label><textarea id="fOutput" placeholder="本环节完成的具体内容"></textarea></div>' +
      '<div class="field"><label>文字文档<i class="tip" data-tip="本环节提交的文字说明 / 文档要点">!</i></label><input type="text" id="fDocument" placeholder="选填"></div>' +
      '<div class="field"><label>核心产物<i class="tip" data-tip="本环节产出的关键成果，如方案、合同、采购单、验收单">!</i></label><input type="text" id="fDeliverable" placeholder="选填"></div>' +
      '<div class="field"><label>核心结论<i class="tip" data-tip="本环节得出的关键判断或结论">!</i></label><textarea id="fConclusion" placeholder="选填" style="min-height:56px;"></textarea></div>' +
      '<div class="field"><label>备注<i class="tip" data-tip="其他补充信息">!</i></label><input type="text" id="fRemark" placeholder="选填"></div>' +
      '<div class="field"><label>附件<i class="tip" data-tip="附件文件名，多个用分号分隔；正式文件上传后续支持">!</i></label><input type="text" id="fAttachment" placeholder="选填"></div>' +
      '<button class="btn primary" id="btnAdvance">完成并推进到下一环节</button>' +
      '</div></div>';
  }

  html += '<div class="panel"><div class="panel-head"><h2>流转记录</h2><span class="sub">共 ' + logs.length + ' 条</span></div>' +
    '<div class="panel-body"><div class="timeline">' + renderTimeline(logs) + '</div></div></div>';

  $('wbRight').innerHTML = html;

  $('btnExportLog').addEventListener('click', () => exportLogs(project, logs));

  if (!isCompleted) {
    $('btnAdvance').addEventListener('click', doAdvance);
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

/* ================= 待办 ================= */
function stageRoles(s) { return (s && s.role) ? s.role.split(';').map(x => x.trim()).filter(Boolean) : []; }
function isStageOwner(s, role) { return stageRoles(s).includes(role); }
function leadRole(s) { const r = stageRoles(s); return r.length ? r[0] : ''; }

function renderTodo() {
  const role = currentRole();
  const active = projects.filter(p => p.status === 'active');
  const mine = active.filter(p => {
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
    const s = stages.find(x => Number(x.stage_no) === Number(p.current_stage));
    const isMine = s && isStageOwner(s, role);
    const roles = stageRoles(s);
    const owner = roles.length ? roles.join(' · ') : '待分配';
    const tag = isMine
      ? '<span class="badge active">待我处理</span>'
      : '<span class="badge gray">' + esc(owner) + ' 处理中</span>';
    return '<div class="list-item" style="padding:14px 0;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px;">' +
      '<div><div style="font-weight:600;">' + esc(p.project_name) + '</div><div class="tl-meta" style="margin:0;">当前环节：' + esc(p.current_stage_name || '—') + '</div></div>' +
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
  $('adminTable').innerHTML = '<table class="table"><thead><tr>' +
    '<th>环节</th><th>环节名称</th><th>负责角色</th><th>说明</th>' +
    '</tr></thead><tbody>' +
    stages.map(s => '<tr><td>' + s.stage_no + '</td><td>' + esc(s.stage_name) + '</td><td>' + roleBadges(s) + '</td><td class="muted">接力推进</td></tr>').join('') +
    '</tbody></table>';
  renderUserTable();
}

function roleOptions(selected) {
  return ROLE_LIST_ADMIN.map(r => '<option value="' + r + '"' + (r === selected ? ' selected' : '') + '>' + r + '</option>').join('');
}

function renderUserTable() {
  const el = $('userTable');
  if (!users.length) {
    el.innerHTML = '<div class="list-empty">暂无用户，请添加</div>';
    return;
  }
  el.innerHTML = '<table class="table"><thead><tr>' +
    '<th>编号</th><th>姓名</th><th>角色</th><th>创建时间</th><th>操作</th>' +
    '</tr></thead><tbody>' +
    users.map(u => '<tr>' +
      '<td>' + esc(u.user_id) + '</td>' +
      '<td>' + esc(u.user_name) + '</td>' +
      '<td><select class="role-cell" data-id="' + esc(u.user_id) + '">' + roleOptions(u.role) + '</select></td>' +
      '<td class="muted">' + esc(u.created_at) + '</td>' +
      '<td><button class="btn sm btn-del" data-id="' + esc(u.user_id) + '">删除</button></td>' +
      '</tr>').join('') +
    '</tbody></table>';

  el.querySelectorAll('.role-cell').forEach(sel => sel.addEventListener('change', async () => {
    try {
      await api('/api/users/update', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: sel.dataset.id, role: sel.value })
      });
      await loadUsers();
      renderUserTable();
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
    } catch (e) { showError(e.message); }
  }));
}

/* ================= 账号 ================= */
function syncRole() {
  const role = currentRole();
  $('sbRole').textContent = role;
  $('accRole').textContent = role;
  $('accRoleBadge').textContent = role;
  if (currentView === 'todo') renderTodo();
  if (currentView === 'workbench' && currentProjectId) openProject(currentProjectId);
}

/* ================= 交互 ================= */
$('btnNew').addEventListener('click', () => { $('newForm').style.display = $('newForm').style.display === 'none' ? '' : 'none'; });
$('btnExport').addEventListener('click', () => {
  if (!projects.length) { showError('暂无项目可导出'); return; }
  exportProjects();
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

$('roleSelect').addEventListener('change', syncRole);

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
    showError('');
    await loadStages();
    await loadProjects();
    await loadUsers();
    renderFlow();
    renderWorkbench();
    syncRole();
  } catch (e) { showError(e.message); }
})();

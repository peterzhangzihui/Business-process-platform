# MCP 接入记录

> 应用：业务流协作平台 · 步骤 9（阶段三）
> 日期：2026-12-06 · 状态：MCP 通路已跑通（导入 1 条 + 导出 2 条），微信访问验证待域名方案确认

---

## 一、定位（先纠偏）

MCP 是「调用外部工具/API 的通道」，**不是自动同步引擎**。本应用是零依赖 Node + CSV 架构，无外部系统对接，因此：

| 方向 | 做法 | 依据 |
|---|---|---|
| 导入 | MCP 工具 `import_projects` 直接写入 `data/projects.csv`（遵守数据契约_v1.md） | 结构化数据（客户/项目）一次性或批量导入 |
| 导出 | 本应用**自有 HTTP API**（`/api/projects`、`/api/analytics`、`/api/alerts` 等）+ MCP 工具 `query_data` 只读查询 + `create_archive` 批量归档包 | 总纲：有 API 配 MCP 连接器 |
| 归档 | ZIP 快照（5 张 CSV 全量 + MANIFEST 追溯清单），**明确标注：归档不是实时同步** | 总纲：无 API 系统做批量归档包 |

## 二、MCP 服务器实现

- 文件：`tools/mcp-server.js`，**零依赖**（stdio 上手写 JSON-RPC 2.0，即 MCP 传输协议；ZIP 为 store-only 手写实现，含 CRC32）
- 运行方式：由 MCP 客户端以 stdio 拉起 `node tools/mcp-server.js`
- 注册位置：`~/.workbuddy/mcp.json` → `mcpServers.business-flow-platform`（首次使用需在 WorkBuddy 连接器管理中「信任」）

## 三、工具清单

### 1. import_projects（导入）
- 输入：`{ projects: [{ project_name*, customer_name*, current_stage?, status? }] }`（* 必填）
- 行为：生成 `PRJ-YYYYMMDD-NNN` 项目 ID；环节名按 `role_stage_map.csv` 映射；**同名同客户幂等跳过**（通俗说法：同一项目重复导入不会产生重复记录，第二次自动跳过、已有数据不覆盖不动）；非法环节号报错
- 写入：`data/projects.csv`（字段与数据契约_v1.md 一致）

### 2. query_data（导出·只读）
- 输入：`{ table: projects|stage_logs|role_stage_map|users|app_config, limit? }`（默认 50 行，上限 500）
- 表名白名单校验，只读不写

### 3. create_archive（导出·归档）
- 输入：无
- 产出：`exports/业务流协作平台_归档_YYYYMMDD_HHMMSS.zip`
  - 内含 `data/` 5 张 CSV 全量 + `MANIFEST.txt`（生成时间、生成方式、逐表行数、口径文档引用）
  - 命名含日期时间 → **可追溯**；ZIP 通过 CRC32 完整性校验

## 四、实测记录（/tmp 临时环境，2026-12-06 22:41）

| 测试项 | 结果 |
|---|---|
| initialize 握手（协议 2024-11-05） | ✓ serverInfo: business-flow-platform 1.0.0 |
| tools/list | ✓ 返回 3 个工具及 inputSchema |
| import_projects 导入 2 条 | ✓ 项目 ID 自动生成（PRJ-20261206-004/005），环节名映射正确 |
| 幂等重导入同名项目 | ✓ skipped「已存在同名同客户项目」 |
| 非法输入（缺 customer_name） | ✓ 报错信息清晰，数据未损坏 |
| query_data 查询 projects | ✓ total 与行数一致 |
| create_archive 生成 ZIP | ✓ Python zipfile 解压 + CRC 校验全部通过 |
| MANIFEST 追溯内容 | ✓ 含时间/方式/逐表行数 |

## 五、风险与边界

1. **权限边界**：MCP 通路是本机管理员级通道——能调用本机 MCP 的进程即可写 `data/*.csv`，绕过应用的网页管理员口令。正式交付多用户部署时，MCP 服务器应仅限本机调用或加令牌校验（待步骤 10 运营手册中固化）。
2. **非实时**：导入/归档均为一次性动作，不做定时轮询同步。
3. **发布覆盖**：WorkBuddy 托管发布用本地 CSV 覆盖线上；MCP 导入的数据随发布同步上线。

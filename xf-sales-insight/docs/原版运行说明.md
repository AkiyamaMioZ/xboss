# xBoss · xFusion 经营与人力分析平台

> 面向业务的功能介绍与设计思路见 [docs/版本说明.md](docs/版本说明.md)。

零第三方 Python 依赖的经营与人力数据平台：SQLite + 标准库 HTTP 服务 + 原生前端 + 本地化 ECharts，内置可接入大模型的 chat 端口。首页是一个会“冒点子”的启动台。

```bash
./run.sh            # 自动创建 .venv、生成演示数据、启动 → http://127.0.0.1:8000
```

| 页面 | 地址 |
| --- | --- |
| **启动台（首页）** | `/`（`?scene=road|lantern|space|forest|lake` 直接打开某个场景） |
| 经营总览 | `/overview.html` |
| 多维分析 | `/analysis.html` |
| 明细查询 | `/detail.html` |
| 客户洞察 | `/customer.html?code=…` |
| 合同详情 | `/contract.html?no=…` |
| 人力资源 · 人力驾驶舱（组织 · 干部 · 员工 × HRBP · 主管） | `/hr-cockpit.html` |
| 人力资源 · 战略到人（SP → BP → 组织 → 人） | `/hr-plan.html` |
| 人力资源 · 岗位人效（预期、产出可调整） | `/hr-efficiency.html` |
| 人力资源 · 人员画像（六维图） | `/hr-people.html` |
| 人力资源 · 数据维护（录入、导入、修订记录） | `/hr-data.html` |
| 人力资源 · 人才结构 | `/hr.html` |
| 人力资源 · 人才盘点（九宫格） | `/hr-review.html` |

- **启动台**：五个动画场景（西部公路、灯笼夜路、星际驾驶舱、智慧森林、湖边夜钓），每隔一段时间从画面里冒出一个“点子”，收进右侧点子栏，点开可看详情、去对应页面核对或直接问助手。点子由 `app/insights/` 从经营、人力两个库里算出，关心度配置在 `app/insights/kpi.json`（改完无需重启）。其他看板都收在顶栏的“经营分析 / 人力资源”二级菜单里。
- **猜你想问 / 一键下钻 / 双版本 AI 分析**：启动台点子栏的“猜你想问”由模型根据增长、下滑、占比变化生成，并按行为个性化排序；点子和问题都能一键下钻（先出数字和图表，再异步补两个角度的 AI 解释，每个数字带出处并由后端核对）；选择会即时影响下次分析的角度。行为与反馈存在 `data/xboss.db`，自填答案在“反馈核验”页人工核验。详见技术方案第 12 节。
- 右下角红色按钮是**站内 Agent**：用文字或语音下达指令，它会按步骤操作页面（筛选、切换视图、排序、翻页、导出、定位、跳转、撤销）。默认使用内置规则引擎，接入大模型的方法见 `app/chat/providers.py`，语音转写见 `app/voice.py`。
- 智能助手已接入 **DeepSeek**：在项目根目录放一个 `config.local.json`（已在 `.gitignore` 中，切勿提交），格式见 `app/settings.py`。没有这个文件时自动使用内置规则引擎。
- 导入真实数据：`.venv/bin/python scripts/import_csv.py 数据.csv --replace`
- 在网址后加 `?theme=dark` 或 `?theme=light` 可以强制指定主题

- **人力资源（HR）**：独立库 `data/hr.db`，与经营看板共用组件和模块契约（`static/js/hr-modules.js`）。人力 2.0 按“组织 · 干部 · 员工 × HRBP · 业务主管”组织页面，口径见技术方案第 16 节；手工调整与导入记录存在 `data/xboss.db`，重新导入人员数据不受影响。导入真实数据：`.venv/bin/python scripts/import_hr_xlsx.py 人员数据.xlsx --snapshot 2026-11-30`（四个 sheet：人员名单/基本信息/绩效评价/薪酬，表头与《测试数据》模板一致）。九宫格算法在 `static/js/hr-talent.js`。月薪与出生日期只落库、不经接口下发。

详细设计见 [docs/技术方案.md](docs/技术方案.md)（改经营 / 人力模块前先看第 15 节“供数口 + 契约检查”，改完运行 `python3 scripts/check_contracts.py`），界面规范与交付检查表见 [docs/UI设计规范.md](docs/UI设计规范.md)。演示数据全部为随机生成的虚构数据。

# xBoss 5.1 · 经营分析驾驶舱

xBoss 是面向单机使用的经营分析工具。可以从一笔商机查看客户拜访、POC 测试、资源投入和成交结果，也可以从经营月报追查异常、对比预测与实际，按部门或个人核对人效。

**首次使用建议先试演示数据。** 示例中的客户、项目、人员和金额均为虚构。基本查询、统计、导入和导出无需配置大模型。

## 本机启动

需要 **Python 3.11 或更高版本**。服务使用 Python 标准库，前端依赖已随仓库提供。以下命令从仓库根目录执行。

### Windows PowerShell

```powershell
Set-Location -LiteralPath .\xf-sales-insight
python --version
python -B -m app.server
```

如果默认 `python` 版本低于 3.11，可改用已安装的新版解释器，例如 `py -3.12 -B -m app.server`。也可以用 `& "完整路径\python.exe" -B -m app.server` 指定解释器。

### Linux 或 GB10

```bash
sh ./run.sh
```

已配置本机 `qwen4-gb10.service` 时，可用 `sh ./run.sh --with-model` 尝试启动该服务。脚本不会下载模型权重。

启动后打开 [驾驶舱](http://127.0.0.1:8765/) 或 [POC 项目清单](http://127.0.0.1:8765/sales.html?layout=compact&view=poc)。[服务状态](http://127.0.0.1:8765/api/health) 可查看版本、数据源和本机模型状态。端口被占用时，在启动命令末尾加 `--port 8769`，并将链接中的端口改为 `8769`。按 Ctrl+C 停止服务。

## 常用入口

下列本机链接需要先启动服务。业务页默认使用精简版，浏览器会记住布局选择。切换布局不改变台账数据。POC 管理、交流关联发现和经营预测从精简版进入。

| 模块 | 从哪里开始 | 可以核对什么 |
| --- | --- | --- |
| 经营发现 | [销售结果](http://127.0.0.1:8765/overview.html?layout=compact) · [问题发现](http://127.0.0.1:8765/insights.html?layout=compact) · [经营预测](http://127.0.0.1:8765/insights.html?layout=compact&mode=forecast) | 合同金额、经营异常、未来三个月的收入、订货、回款和费用 |
| 销售分析 | [拜访提醒](http://127.0.0.1:8765/sales.html?layout=compact&view=plans) · [拜访记录](http://127.0.0.1:8765/sales.html?layout=compact&view=visits) · [交流关联发现](http://127.0.0.1:8765/sales.html?layout=compact&view=discovery) | 客户跟进、纪要、成交前拜访次数和关键词与成交的关联 |
| POC 管理 | [项目清单](http://127.0.0.1:8765/sales.html?layout=compact&view=poc) · [测试执行](http://127.0.0.1:8765/sales.html?layout=compact&view=poc&poc=tasks) · [分析与复盘](http://127.0.0.1:8765/sales.html?layout=compact&view=poc&poc=discovery) | 技术验收、复测、资源成本、通过后未成交的机会点 |
| 人力资源 | [人均效益](http://127.0.0.1:8765/hr-efficiency.html?layout=compact) · [部门](http://127.0.0.1:8765/hr-efficiency.html?layout=compact&view=dept) · [个人](http://127.0.0.1:8765/hr-efficiency.html?layout=compact&view=person) | 销售额、年度目标、拜访次数、报销金额和 POC 参与情况 |
| 伙伴经营 | [伙伴信息](http://127.0.0.1:8765/pt-cockpit.html?layout=compact) · [负责人对应](http://127.0.0.1:8765/pt-cockpit.html?layout=compact&view=owners) | 伙伴、负责人、工号匹配和关联项目 |
| 数据接入 | [经营表](http://127.0.0.1:8765/sources.html?layout=compact#tables) · [人效录入](http://127.0.0.1:8765/hr-data.html?layout=compact) · [版本记录](http://127.0.0.1:8765/sources.html?layout=compact#history) | 模板、文件要求、差异预览、变更确认和历史版本 |

## 走一遍 POC 项目

1. 打开 [POC 总览](http://127.0.0.1:8765/sales.html?layout=compact&view=poc&poc=overview)，点击「战略」「核心」「商业」或「一般」。指标、采购计划、风险、项目进度和待协调支持随选择更新。再次点击当前等级或点「全部」取消筛选。
2. 点击「查看全部」进入带等级筛选的项目清单，再选一个项目。查看需求调研、竞品交付与客户评价、现场条件、模型需求及各部门的验收标准。
3. 在「测试记录」查看任务的首次测试和复测。复测时在原任务下追加，保留失败记录和整改原因。一个项目可以有多项任务，多次复测不会增加项目数。
4. 在 [资源投入](http://127.0.0.1:8765/sales.html?layout=compact&view=poc&poc=costs) 核对设备和人力排期，回到「分析与复盘」查看首次通过率、复测率和技术通过后失单的项目。**技术通过、客户认可和商机成交分别登记**，同一机会点的预算与商机金额只计一次。

新建项目时先在 CRM 建立客户和机会点。批量录入可从 [一个项目、两项任务的 CSV 示例](xf-sales-insight/README.md#poc-导入示例) 开始。字段要求、验收规则和指标分母见 [POC 使用说明](xf-sales-insight/README.md#poc-管理)。

## 换成自己的数据

实际录入前，请在销售分析确认已切换到「本机台账」。经营月报、销售合同和 CRM 各有自己的数据来源。月报收入与合同报告金额需要分别核对。

| 数据 | 导入后如何变化 |
| --- | --- |
| [经营表](http://127.0.0.1:8765/sources.html?layout=compact#tables) | 默认整批替换。已有自有经营数据时可选「按月更新」，仅替换本批涉及的表和月份。重报一个月需提供该表整月数据。 |
| [人员台账](http://127.0.0.1:8765/sources.html?layout=compact#hr) 和 [伙伴台账](http://127.0.0.1:8765/sources.html?layout=compact#partner) | 各自整版替换。请一并上传需要保留的附表。经营表、人员和伙伴台账可从版本记录切回旧版。 |
| [POC 台账](http://127.0.0.1:8765/sources.html?layout=compact#poc) | UTF-8 CSV，最多 1 MB、500 行。只追加新项目，完全相同的已有记录跳过，同号内容冲突时整批停止。已有项目从项目管理编辑，复测从测试执行追加。 |
| [销售合同 CSV](xf-sales-insight/static/sales-contracts-template.csv) | 通过 `XBOSS_SALES_CSV` 指定文件。按合同号核对唯一性，按最终客户编码建立名录。详见 [合同字段和金额单位](xf-sales-insight/README.md#销售数据)。 |

经营、人员和伙伴台账先预览差异。遇到合并完全重复行、原记录未保留或关键字段变化时，需逐类确认并填写原因。建议先备份本机数据库，再导入真实资料。

## 预测、AI 与本机数据

- 在 [预测与实际](http://127.0.0.1:8765/insights.html?layout=compact&mode=forecast&fc=history) 区分历史回测和当时保存的预测。要保留当期原值，请在月报结账后点「保存本期预测」。在 [数据挖掘](http://127.0.0.1:8765/insights.html?layout=compact&mode=forecast&fc=mine) 追查偏差较大的月份和代表处。
- 交流关联发现、POC 复盘和预测偏差分析可使用外部模型。不同入口发送的数据不同，调用前请核对目标主机和 [模型配置与发送范围](xf-sales-insight/README.md#可选的外部模型)。
- 服务仅监听本机回环地址。默认数据库为 `xf-sales-insight/data/learning.db`，可用 `XBOSS_LEARNING_DB` 指定其他路径。停止服务后再复制数据库。请将业务数据、备份和 API 密钥保存在仓库外。
- [xf-sales-insight](xf-sales-insight/) 是 xBoss 主应用。[partner-ops](partner-ops/README.md) 是独立的伙伴运营系统。启动 xBoss 无需启动它，两套系统不自动同步数据。

## 更多资料

[部署、配置与测试](xf-sales-insight/README.md) · [经营数据字典](xf-sales-insight/docs/经营数据字典.md) · [经营问题与口径](xf-sales-insight/docs/经营问题与口径.md) · [人力数据与口径](xf-sales-insight/docs/人力数据与口径.md) · [伙伴经营](xf-sales-insight/docs/伙伴经营.md) · [版本记录](CHANGELOG.md)

[经营空白模板](http://127.0.0.1:8765/api/ops/template.xlsx) · [演示工作簿](http://127.0.0.1:8765/api/ops/template.xlsx?demo=1) · [人力模板](http://127.0.0.1:8765/api/ops/template.xlsx?domain=hr) · [伙伴模板](http://127.0.0.1:8765/api/ops/template.xlsx?domain=partner)

<details>
<summary>展开完整版演示案例与驾驶舱操作</summary>

### 从人员配置查到伙伴经营

[人力驾驶舱](http://127.0.0.1:8765/hr-cockpit.html?layout=full)和[伙伴经营面板](http://127.0.0.1:8765/pt-cockpit.html?layout=full)提供完整专题视图。第一次打开时，可以用演示数据走一次复盘。

1. 在首页问“正式员工和合作人员各有多少？”。[人员构成](http://127.0.0.1:8765/insights.html?layout=full&mode=hr&id=hr_headcount)显示在岗 443 人，其中正式员工 394 人、合作人员 49 人。点部门图可核对构成。也可以直接问“伙伴经理有多少人？”。
2. 翻到「接着看」，打开[伙伴负责人覆盖](http://127.0.0.1:8765/insights.html?layout=full&mode=partner&id=partner_owners)。265 家伙伴中，159 家能按工号核对，另 106 家需要补充或校对工号。点图上的「待核对」查看名单。
3. 在[伙伴问题](http://127.0.0.1:8765/insights.html?layout=full&mode=partner&id=partner_watch)中选择「动态与名单」。6 条生效记录命中 8 项业务，先查 3 项优先事项。点「合同入账」查看命中记录，再回看原表适用范围和日期。

三步各自保留台账日期和数据版本。页底的模型建议供核查用，数据来源和计算范围见同页「统计口径」。

### 用三件事试一遍经营月报

1. **有预算结余，哪些代表处还超了？** 打开[预算执行](http://127.0.0.1:8765/insights.html?layout=full&id=budget_pressure)。2026 年 11 月的演示数据里，整体还余 14.66 万元，北京和深圳却合计超了 458.72 万元。点北京的条形，追问“上月呢”，范围会保留。
2. **哪些项目既延期，又有逾期款未收？** 打开[项目和应收交叉核对](http://127.0.0.1:8765/insights.html?layout=full&id=ar_projects)。点图上的 AI-024，查看该项目的历月进度和关联单据。项目延期 16 天，逾期余额 429,120 元。是否存在付款前置条件，还要核对合同。可从本机模型给出的方向创建跟进。
3. **明天先看什么？** 在[问题库](http://127.0.0.1:8765/insights.html?layout=full&mode=library)选择关注，在[个人提醒](http://127.0.0.1:8765/insights.html?layout=full&mode=alerts)保存“应收逾期超过 30 天”等条件，或从[会议纪要](http://127.0.0.1:8765/sources.html#meetings)提取问题。只有勾选并确认的纪要内容会影响推荐。到期跟进回到首页，点击与追问从次日起影响排序。

### 让评审意见进入推荐

在[问题库](http://127.0.0.1:8765/insights.html?layout=full&mode=library)打开「评审意见」，下载[经营问题评审表](http://127.0.0.1:8765/api/ops/review.xlsx)。会上可给 60 个问题和 9 组联看标优先级。会后在同一入口读入表格，逐条勾选并确认。优先项加入关注，暂缓项减少推荐。可在「当前偏好」恢复常规推荐。负责人、备注和表中的示例金额不会写入经营库。### 驾驶舱场景

在[西部公路](http://127.0.0.1:8765/?scene=road)切换敞篷跑车、硬派越野和复古 GT，选择车漆。F 进入沉浸，拖动环视，W 加速，A / D 控制方向，空格互动，R 回正，Esc 返回。场景可随设备时间切换。还可以在[湖边夜钓](http://127.0.0.1:8765/?scene=lake)抛竿、提竿，或在[星际航行](http://127.0.0.1:8765/?scene=space)里穿过导航环。详见[三景玩法](xf-sales-insight/docs/场景生成记录.md)。

</details>

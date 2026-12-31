# xBoss 6.0 · 经营分析驾驶舱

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

启动后打开 [驾驶舱](http://127.0.0.1:8765/) 或 [POC 项目清单](http://127.0.0.1:8765/sales.html?view=poc)。[服务状态](http://127.0.0.1:8765/api/health) 可查看版本、数据源和本机模型状态。端口被占用时，在启动命令末尾加 `--port 8769`，并将链接中的端口改为 `8769`。按 Ctrl+C 停止服务。

## 常用入口

启动本机服务后即可打开以下入口。6.0 只提供简化版，旧书签中的版式参数会自动忽略。

| 模块 | 从哪里开始 | 可以核对什么 |
| --- | --- | --- |
| 经营发现 | [销售结果](http://127.0.0.1:8765/overview.html) · [问题发现](http://127.0.0.1:8765/insights.html) · [经营预测](http://127.0.0.1:8765/insights.html?mode=forecast) | 合同金额、经营异常、未来三个月的收入、订货、回款和费用 |
| 销售分析 | [拜访提醒](http://127.0.0.1:8765/sales.html?view=plans) · [拜访记录](http://127.0.0.1:8765/sales.html?view=visits) · [交流关联发现](http://127.0.0.1:8765/sales.html?view=discovery) | 客户跟进、纪要、成交前拜访次数和关键词与成交的关联 |
| POC 管理 | [项目清单](http://127.0.0.1:8765/sales.html?view=poc) · [测试执行](http://127.0.0.1:8765/sales.html?view=poc&poc=tasks) · [分析与复盘](http://127.0.0.1:8765/sales.html?view=poc&poc=discovery) | 技术验收、复测、资源成本、通过后未成交的机会点 |
| 人力资源 | [人均效益](http://127.0.0.1:8765/hr-efficiency.html) · [部门](http://127.0.0.1:8765/hr-efficiency.html?view=dept) · [个人](http://127.0.0.1:8765/hr-efficiency.html?view=person) | 销售额、年度目标、拜访次数、报销金额和 POC 参与情况 |
| 伙伴经营 | [伙伴信息](http://127.0.0.1:8765/pt-cockpit.html) · [负责人对应](http://127.0.0.1:8765/pt-cockpit.html?view=owners) | 伙伴、负责人、工号匹配和关联项目 |
| 数据接入 | [经营表](http://127.0.0.1:8765/sources.html#tables) · [人效录入](http://127.0.0.1:8765/hr-data.html) · [版本记录](http://127.0.0.1:8765/sources.html#history) | 模板、文件要求、差异预览、变更确认和历史版本 |

## 走一遍 POC 项目

1. 打开 [POC 总览](http://127.0.0.1:8765/sales.html?view=poc&poc=overview)，点击「战略」「核心」「商业」或「一般」。指标、采购计划、风险、项目进度和待协调支持随选择更新。再次点击当前等级或点「全部」取消筛选。
2. 点击「查看全部」进入带等级筛选的项目清单，再选一个项目。查看需求调研、竞品交付与客户评价、现场条件、模型需求及各部门的验收标准。
3. 在「测试记录」查看任务的首次测试和复测。复测时在原任务下追加，保留失败记录和整改原因。一个项目可以有多项任务，多次复测不会增加项目数。
4. 在 [资源投入](http://127.0.0.1:8765/sales.html?view=poc&poc=costs) 核对设备和人力排期，回到「分析与复盘」查看首次通过率、复测率和技术通过后失单的项目。**技术通过、客户认可和商机成交分别登记**，同一机会点的预算与商机金额只计一次。

新建项目时先在 CRM 建立客户和机会点。批量录入可从 [一个项目、两项任务的 CSV 示例](xf-sales-insight/README.md#poc-导入示例) 开始。字段要求、验收规则和指标分母见 [POC 使用说明](xf-sales-insight/README.md#poc-管理)。

## 换成自己的数据

实际录入前，请在销售分析确认已切换到「本机台账」。经营月报、销售合同和 CRM 各有自己的数据来源。月报收入与合同报告金额需要分别核对。

| 数据 | 导入后如何变化 |
| --- | --- |
| [经营表](http://127.0.0.1:8765/sources.html#tables) | 默认整批替换。已有自有经营数据时可选「按月更新」，仅替换本批涉及的表和月份。重报一个月需提供该表整月数据。 |
| [人员台账](http://127.0.0.1:8765/sources.html#hr) 和 [伙伴台账](http://127.0.0.1:8765/sources.html#partner) | 各自整版替换。请一并上传需要保留的附表。经营表、人员和伙伴台账可从版本记录切回旧版。 |
| [POC 台账](http://127.0.0.1:8765/sources.html#poc) | UTF-8 CSV，最多 1 MB、500 行。只追加新项目，完全相同的已有记录跳过，同号内容冲突时整批停止。已有项目从项目管理编辑，复测从测试执行追加。 |
| [销售合同 CSV](xf-sales-insight/static/sales-contracts-template.csv) | 通过 `XBOSS_SALES_CSV` 指定文件。按合同号核对唯一性，按最终客户编码建立名录。详见 [合同字段和金额单位](xf-sales-insight/README.md#销售数据)。 |

经营、人员和伙伴台账先预览差异。遇到合并完全重复行、原记录未保留或关键字段变化时，需逐类确认并填写原因。建议先备份本机数据库，再导入真实资料。

## 预测、AI 与本机数据

- 在 [预测与实际](http://127.0.0.1:8765/insights.html?mode=forecast&fc=history) 区分历史回测和当时保存的预测。要保留当期原值，请在月报结账后点「保存本期预测」。在 [数据挖掘](http://127.0.0.1:8765/insights.html?mode=forecast&fc=mine) 追查偏差较大的月份和代表处。
- 交流关联发现、POC 复盘和预测偏差分析可使用外部模型。不同入口发送的数据不同，调用前请核对目标主机和 [模型配置与发送范围](xf-sales-insight/README.md#可选的外部模型)。
- 服务仅监听本机回环地址。默认数据库为 `xf-sales-insight/data/learning.db`，可用 `XBOSS_LEARNING_DB` 指定其他路径。停止服务后再复制数据库。请将业务数据、备份和 API 密钥保存在仓库外。
- [xf-sales-insight](xf-sales-insight/) 是 xBoss 主应用。[partner-ops](partner-ops/README.md) 是独立的伙伴运营系统。启动 xBoss 无需启动它，两套系统不自动同步数据。

## 更多资料

[部署、配置与测试](xf-sales-insight/README.md) · [经营数据字典](xf-sales-insight/docs/经营数据字典.md) · [经营问题与口径](xf-sales-insight/docs/经营问题与口径.md) · [人力数据与口径](xf-sales-insight/docs/人力数据与口径.md) · [伙伴经营](xf-sales-insight/docs/伙伴经营.md) · [版本记录](CHANGELOG.md)

[经营空白模板](http://127.0.0.1:8765/api/ops/template.xlsx) · [演示工作簿](http://127.0.0.1:8765/api/ops/template.xlsx?demo=1) · [人力模板](http://127.0.0.1:8765/api/ops/template.xlsx?domain=hr) · [伙伴模板](http://127.0.0.1:8765/api/ops/template.xlsx?domain=partner)

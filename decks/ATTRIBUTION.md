# 卡组来源与许可

| 文件 | 来源 | 许可 |
|---|---|---|
| `business-ja.json`、`expressions-ja.json`、`vocab-ja.json` | Hanaseru 自编 | MIT（随仓库） |
| `hanabira/N1.json`、`hanabira/N2.json` | [hanabira.org-japanese-content](https://github.com/tristcoil/hanabira.org-japanese-content) `grammar_json/`，原样复制，具体 commit 见 `hanabira/SOURCE.json` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `grammar-hanabira.json` | 基于上面的 hanabira 数据改编 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

## hanabira.org

文法条目（句型、英文说明、接续、原例句）来自 [hanabira.org](https://hanabira.org) 的开源内容仓库
[tristcoil/hanabira.org-japanese-content](https://github.com/tristcoil/hanabira.org-japanese-content)，
© hanabira.org，按 Creative Commons Attribution 4.0 International 许可使用。

**我们做的修改**（`grammar-hanabira.json`）：
- 从 N1/N2 共 436 条中挑选面试和商务口语常用的句型，作为复习卡片；
- 新增中文提示、中文意思和中文说明；
- 例句改写为面试、商务场景（原例句保留在 `hanabira/` 中）；
- 在 `source_issues` 字段记录发现的原文问题（例句错误、用法不当等）；
- `reviewed` 表示是否经过人工校对。

更新上游数据：`node scripts/import-hanabira.mjs sync`。

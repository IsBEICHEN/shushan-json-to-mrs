# 书山聚合 JSON 转用心读书

这是一个把书山聚合阅读 3.0 JSON 转成用心读书小说源的 Agent Skill。仓库提供转换脚本和适配说明。原版 JSON、适配模板和原生 `.mrs` 文件都由使用者在本地提供和保管。

## 给 Agent 使用

让 Agent 读取 [SKILL.md](SKILL.md)，并提供本地原版附件的路径。如果已有适配模板，也提供私下保存的模板目录。Codex 用户可以把仓库放到本地 `~/.codex/skills/`，然后调用 `$shushan-json-to-mrs`。

## 命令行

在仓库目录运行。需要 Node.js 20 或更高版本，无需安装 npm 依赖。

```bash
node scripts/convert.mjs inspect "原版.json"
node scripts/convert.mjs convert "原版.json" --assets "本地模板目录" --app http://192.168.1.50:8080 --out "书山聚合-小说.mrs"
```

把示例地址替换成 App 显示的地址。导出文件使用独立便携副本，导入后可在书源登录页重新登录。首次使用或原版规则发生变化时，按[适配流程](references/new-release.md)准备本地模板。

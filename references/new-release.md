# 准备本地模板与适配新版本

用 `--assets <目录>` 指定私下保存的模板目录，省略时脚本查找仓库里的本地 `assets/`。目录里准备 `<版本>.mrs.json` 和 `versions.json`，后者是以版本号为键、含 `digest` 的对象。若用户另有同版本原生包，可在同目录保存 `<版本>.mrs` 并登记其 `nativeSha256`。输出和这些输入文件均应留在本地。即使没有模板，也可以先运行 `inspect`，输出原版版本与规则摘要。

## 找出变更

~~~text
node scripts/convert.mjs inspect "新原版.json" --against "已适配同版本的旧原版.json"
~~~

`changedRules` 只列有变化的字段，`jsLib` 有变化时需在本地对比函数差异。旧原版应与本地适配记录相符。开始时对照新附件的版本和更新说明，并核对实际行为。无旧原版或模板时，按涉及范围分别核对原版定义、请求参数和 App 实测结果。可使用已有的 `mrs-skills` 查 MRS 模型与调试接口。工具的初次通用转换输出可以作为参考。

## 在适配模板上改动

- 从最近的已适配 `assets/<版本>.mrs.json` 复制新模板。移植新行为到 MRS 的请求和响应规则，顺带更新书源备注、登录页显示版本和 `params.version`。用递增的 MRS 规则修订号表示实际改动。
- 阅读链使用 `/api/search`、`/api/detail`、`/api/catalog`、`/api/content`。书籍和章节地址的 `mrsPayload` 保持可向后读取。线路参数可改变实际请求域名，默认保留 v1。只有附件和旧规则都能证实的线路才纳入可选项。
- 发现分两步。先调用 `/api/discover` 获取当前分类的动态 `sing`，再调用 `/api/discover/books` 取书。番茄的字数、状态和排序来自开放参数，两步都要带同样的 `selected_items`。迁移分类分组时保留原有选项的兼容映射。
- 保留已有登录和简介切换。只有服务端真实返回且校验匹配当前章节的评论数据，才生成 `<comment />`。阅读 3.0 的 `java.*` 不能直接作为 MRS 运行时 API。保留便携模板的空 Token，避免把 App 回读结果直接写成共享模板。

## 验证和登记

1. 用 MRS Schema 和 `mrs eval` 检查新模板。旧版评估器曾把 App 的响应参数 `html` 判为未定义，实测结果与静态诊断分别记录。对于运行时必需却无法核对的参数，应报告阻塞。
2. 通过实际 App 调试接口验证搜索、详情、目录、正文，再覆盖本次改动。例如验证两个榜单请求是否带筛选、切换线路后的 URL 和正文、返回段评标签是否来自上游。测试可在内存中的副本使用用户提供的 Token，避免写进共享规则和导出包。页面点击和登录流程只在实际操作后宣称通过。
3. 将已验证模板存为本地模板目录的 `<新版本>.mrs.json`，用 `inspect` 报告的真实规则摘要为本地 `versions.json` 新增条目。然后执行 `convert --assets <目录> --app <电脑写源地址>`。校对 App 返回单个书源和导出字节数。只有经过无凭据导出并校验后，才可把原生包和 `nativeSha256` 加入同一私下保管的目录。

若 App 不可达或没有可用的登录状态，交付已完成的部分，说明当前是模板、App 导出文件还是实测效果。现有 App 的实际导出响应包含 `fileName`、`size`、`count` 和 `base64`，脚本按该结构读取。 [用心读书书源接口](https://github.com/freenovel123/read-with-heart-docs/blob/main/docs/web-api/site-management.md) · [用心读书 App 调试接口](https://github.com/freenovel123/read-with-heart-docs/blob/main/docs/web-api/debug.md)

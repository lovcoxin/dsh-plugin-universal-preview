# 通用文件预览（DSH 插件）

给 DeepSeek Harness 右侧栏的「文件预览」补上三类内置打不开的文件：**老编码文本**（GBK/GB18030、UTF-16）、**任意二进制**（十六进制只读视图）、**字体**（试排）。所有视图只读，不改写文件。

[![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/lovcoxin/dsh-plugin-universal-preview)

## 它解决什么

DSH 内置的文件预览只接受严格 UTF-8 文本；遇到 GBK 等编码时，读文件这一层就会失败，界面统一显示「该格式文件暂时无法预览」——看起来像「格式不支持」，实际是编码问题。同时，内置预览对视频、压缩包、可执行文件等后缀直接判定为不可预览。

| 视图 | 覆盖后缀 | 行为 |
|---|---|---|
| 文本（老编码兼容） | `cmd` `bat` `ps1` `psm1` `psd1` `reg` `ini` `cfg` `conf` `properties` `inf` | 严格 UTF-8 → 按 BOM 判 UTF-16 → GB18030；标出实际编码、行数、字节数 |
| 十六进制 | 音视频、压缩包、可执行、磁盘镜像/数据库、PSD/AI/TIFF/HEIC、odt/ods/odp/pages/numbers | 只读十六进制（偏移 + 十六进制 + ASCII），按 4 KiB → 32 KiB → 256 KiB 分级展开 |
| 字体预览 | `ttf` `otf` `woff` `woff2` | 用 `FontFace` 加载后按 5 档字号试排中英文样张 |

内置已有渲染器的类型（Markdown、图片、PDF、Office、Excel 等）不受影响；文本族因为要压过内置代码高亮（它对 GBK 必然失败），注册在扩展档，需要语法高亮时可在「打开方式」里切回「代码」。

## 安装

从 GitCode（主源）或 GitHub 镜像安装，锁定版本 tag：

```powershell
dsh plugin add git+https://gitcode.com/lovcoxin/dsh-plugin-universal-preview.git#v0.1.0
# 或
dsh plugin add git+https://github.com/lovcoxin/dsh-plugin-universal-preview.git#v0.1.0
```

安装后刷新页面。卸载：`dsh plugin remove @local/dsh-universal-preview`（或在「设置 → 插件」里停用）。

## 配置

「设置 → 通用文件预览」提供六项：三个视图族开关（保存后需刷新页面）、文本显示上限、十六进制初始/最大窗口（立即生效）。偏好存在浏览器 localStorage，不写 profile 配置。

## 限制

- 完整字节读取受 Host 的 `maxFileBytes` 限制（默认 **32 MiB**），更大的文件请用「在应用中打开」。
- 十六进制按窗口展开，超过最大窗口的部分不显示。
- 文本超过显示上限会截断并提示。
- 视频/音频只显示十六进制，**不播放**；压缩包**不列目录**；字体不解析字体名与授权信息。
- 编码判定是启发式的：GB18030 能解绝大多数 GBK 字节；极短文件或非中文 ANSI 文本可能标错编码。
- 视图内文案目前是中文常量，未接入客户端 locale 服务。

## 开发

源码即产物（无构建步骤）：

- `client.js`：浏览器半边，注册三个文档渲染器（`ctx.documentPreviews` + `sidebar.right.tab.document` 插槽），并注册设置页；
- `index.js`：Host 半边为空（无需 Host 服务）；
- `cordis.patch.yml`：把 bundle 插入 Loader；
- `docs/DETAIL.md`：插件详情页文案。

本地开发用 `dsh plugin add <本目录绝对路径>` 链接安装，改完刷新页面即可；发布前改为从 git tag 安装验证一次。

## 许可

[MIT](LICENSE) © 2026 lovcoxin

代码由 AI 协助生成，作者审阅并对结果负责。

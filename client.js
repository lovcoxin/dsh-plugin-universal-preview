/**
 * Universal file preview — browser half.
 *
 * Registers three document renderers through the public preview extension
 * points (`ctx.documentPreviews` plus the keyed `sidebar.right.tab.document`
 * slot). All three use the owner's shared `bytes-complete` loader, so the
 * preview frame keeps its own loading, failure, reload and navigator chrome.
 *
 * - legacy text: cmd/bat/ps1/... decoded as strict UTF-8, then UTF-16 by BOM,
 *   then GB18030. The built-in text body refuses non-UTF-8 bytes outright, so
 *   those files used to show "Preview is not available for this file type yet".
 * - binary: a windowed hex dump for the formats the built-in preview reports as
 *   unviewable (media, archives, executables, disk images, design files).
 * - font: a specimen rendered with the file loaded through FontFace.
 *
 * Every definition keeps the same suffix length as any built-in viewer it
 * overlaps. The text family registers at the `extension` band because the
 * built-in code viewer claims `ini`/`cfg`/`ps1`/`psm1`/`psd1` with a strict
 * UTF-8 read that always fails on the encodings this viewer exists for; the
 * binary and font families have no competitor and stay additive at `builtin`.
 * Nothing here writes to the file.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-universal-preview',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useRef, useState } = React

    const NS = '@local/dsh-universal-preview'
    const TEXT_ID = NS + '/text'
    const BINARY_ID = NS + '/binary'
    const FONT_ID = NS + '/font'

    /**
     * Legacy Windows script and configuration suffixes; ANSI/GBK are common here.
     * `ini`, `cfg`, `ps1`, `psm1` and `psd1` are also claimed by the built-in code
     * viewer, whose strict-UTF-8 read always fails on the encodings this viewer
     * exists for — so the text family registers at the `extension` band and wins
     * those suffixes by default.
     */
    const TEXT_EXTENSIONS = [
      'cmd', 'bat', 'ps1', 'psm1', 'psd1', 'reg', 'ini', 'cfg', 'conf', 'properties', 'inf',
    ]

    /** Container suffixes the built-in preview refuses before reading a byte. */
    const BINARY_EXTENSIONS = [
      // video
      'mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'wmv', 'm4v',
      // audio
      'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'wma', 'opus',
      // archives
      'zip', 'gz', 'tgz', 'bz2', 'xz', 'zst', '7z', 'rar', 'tar', 'jar',
      // executables and compiled objects
      'exe', 'dll', 'so', 'dylib', 'bin', 'o', 'class', 'pyc', 'wasm',
      // disk images and databases
      'dmg', 'iso', 'img', 'sqlite', 'db',
      // design documents and images without a renderer
      'psd', 'ai', 'sketch', 'tiff', 'tif', 'heic', 'heif', 'avif',
      // office formats the built-in converter does not claim
      'odt', 'ods', 'odp', 'pages', 'numbers',
    ]

    /** Fonts the browser can load through FontFace. */
    const FONT_EXTENSIONS = ['ttf', 'otf', 'woff', 'woff2']

    /** localStorage key for the preferences page; other keys are namespaced the same way. */
    const SETTINGS_KEY = 'dsh.universal-preview.settings.v1'

    /** Preferences, with the defaults the page shows when nothing is saved. */
    const DEFAULT_SETTINGS = {
      text: true,
      binary: true,
      font: true,
      textLimit: 2000000,
      hexStart: 4096,
      hexMax: 262144,
    }

    /**
     * Coerce a stored or edited value set into a usable shape.
     * @param raw - parsed localStorage value, or undefined.
     * @returns a complete, validated preference set.
     */
    function normalizeSettings(raw) {
      const value = raw !== null && typeof raw === 'object' ? raw : {}
      const textLimit = [1000000, 2000000, 5000000].includes(value.textLimit) ? value.textLimit : DEFAULT_SETTINGS.textLimit
      const hexStart = [4096, 16384, 65536].includes(value.hexStart) ? value.hexStart : DEFAULT_SETTINGS.hexStart
      const hexMax = [262144, 1048576, 4194304].includes(value.hexMax) ? value.hexMax : DEFAULT_SETTINGS.hexMax
      return {
        text: value.text !== false,
        binary: value.binary !== false,
        font: value.font !== false,
        textLimit,
        hexStart,
        hexMax: hexMax > hexStart ? hexMax : Math.min(4194304, hexStart * 8),
      }
    }

    /** Read the saved preferences, falling back to defaults on any storage or parse failure. */
    function loadSettings() {
      try {
        const stored = window.localStorage.getItem(SETTINGS_KEY)
        return normalizeSettings(stored === null ? undefined : JSON.parse(stored))
      } catch (error) {
        return normalizeSettings(undefined)
      }
    }

    /** The values every body reads; the settings page replaces this object on save. */
    let settings = loadSettings()

    /** Hex windows derived from the two size preferences, ascending and de-duplicated. */
    function hexSteps() {
      const middle = Math.max(settings.hexStart * 8, settings.hexStart)
      return [...new Set([settings.hexStart, middle, settings.hexMax])].sort((left, right) => left - right)
    }

    const MONO = 'ui-monospace, SFMono-Regular, "Cascadia Mono", Consolas, "Liberation Mono", monospace'
    // Theme tokens that exist in both light and dark (see the Client Theme inspect
    // provider): a made-up token name silently falls back to a light-theme hex and
    // turns the body unreadable on a dark surface.
    const INK = 'var(--dsw-alias-label-primary, #1f2328)'
    const MUTED = 'var(--dsw-alias-label-secondary, #6b7280)'
    const HAIRLINE = 'var(--dsw-alias-border-l1, rgba(127, 127, 127, 0.25))'

    /**
     * Decode one file's bytes into text plus the encoding actually used.
     * @param bytes - the complete file content.
     * @returns the decoded text, a display label, and whether characters were lost.
     */
    function decodeBytes(bytes) {
      if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
        return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8 (BOM)' }
      }
      if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
        return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16LE' }
      }
      if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
        return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16BE' }
      }
      try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }
      } catch (error) {
        // Not UTF-8: fall through to the Chinese ANSI code page.
      }
      try {
        return { text: new TextDecoder('gb18030', { fatal: true }).decode(bytes), encoding: 'GB18030' }
      } catch (error) {
        const lossy = new TextDecoder('gb18030').decode(bytes)
        return { text: lossy, encoding: 'GB18030（含无法映射的字节）', lossy: true }
      }
    }

    /** The last path segment of a resource address, for a name label. */
    function nameOf(address) {
      const raw = String(address)
      const segment = raw.slice(raw.lastIndexOf('/') + 1)
      try {
        return decodeURIComponent(segment)
      } catch (error) {
        return segment
      }
    }

    /** Badge row shared by the text and binary bodies. */
    function MetaRow({ items }) {
      return h('div', {
        style: {
          display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center',
          padding: '10px 16px 0', fontSize: 12, color: MUTED, fontFamily: MONO,
        },
      }, items.map((item, index) => h('span', {
        key: index,
        style: {
          border: '1px solid ' + HAIRLINE, borderRadius: 999, padding: '2px 8px',
          whiteSpace: 'nowrap',
        },
      }, item)))
    }

    /** Legacy-encoded text, shown as source. */
    function TextBody({ content, wrap }) {
      const bytes = content !== undefined && content.kind === 'bytes' ? content.data : undefined
      const decoded = useMemo(() => (bytes === undefined ? undefined : decodeBytes(bytes)), [bytes])
      if (bytes === undefined || decoded === undefined) return null
      const limit = settings.textLimit
      const truncated = decoded.text.length > limit
      const text = truncated ? decoded.text.slice(0, limit) : decoded.text
      const lines = text.length === 0 ? 0 : text.split('\n').length
      return h(React.Fragment, null,
        h(MetaRow, {
          items: [
            '编码 ' + decoded.encoding,
            lines + ' 行',
            bytes.length + ' 字节',
            ...(decoded.lossy === true ? ['部分字节无法映射'] : []),
          ],
        }),
        truncated && h('p', {
          style: { margin: '8px 16px 0', fontSize: 12, color: MUTED },
        }, '文件较大，仅显示前 ' + limit + ' 个字符；完整内容请用右侧「在应用中打开」。'),
        h('pre', {
          style: {
            margin: 0, padding: '12px 16px 24px', fontFamily: MONO, fontSize: 13,
            lineHeight: 1.6, color: INK, tabSize: 4,
            whiteSpace: wrap ? 'pre-wrap' : 'pre',
            wordBreak: wrap ? 'break-word' : 'normal',
          },
        }, text))
    }

    /**
     * Render `length` bytes as offset / hex / ASCII rows.
     * @param bytes - the complete file content.
     * @param length - how many leading bytes to dump.
     * @returns the dump as one newline-joined string.
     */
    function dumpHex(bytes, length) {
      const out = []
      for (let offset = 0; offset < length; offset += 16) {
        const chunk = bytes.subarray(offset, Math.min(offset + 16, length))
        let hex = ''
        let ascii = ''
        for (let index = 0; index < 16; index += 1) {
          if (index < chunk.length) {
            const byte = chunk[index]
            hex += (byte < 16 ? '0' : '') + byte.toString(16).toUpperCase() + ' '
            ascii += byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.'
          } else {
            hex += '   '
          }
          if (index === 7) hex += ' '
        }
        out.push(offset.toString(16).toUpperCase().padStart(8, '0') + '  ' + hex + ' |' + ascii + '|')
      }
      return out.join('\n')
    }

    /** One window of a hex dump, extended on demand. */
    function HexBody({ content, resourceAddress }) {
      const bytes = content !== undefined && content.kind === 'bytes' ? content.data : undefined
      const [step, setStep] = useState(0)
      useEffect(() => { setStep(0) }, [bytes])
      // Every hook stays above the empty guard so a reload cannot change the hook order.
      const steps = hexSteps()
      const index = Math.min(step, steps.length - 1)
      const target = bytes === undefined ? 0 : Math.min(bytes.length, steps[index])
      const lines = useMemo(() => (bytes === undefined ? '' : dumpHex(bytes, target)), [bytes, target])
      if (bytes === undefined) return null
      const more = index < steps.length - 1 && target < bytes.length
      return h(React.Fragment, null,
        h(MetaRow, {
          items: [nameOf(resourceAddress), bytes.length + ' 字节', '显示前 ' + target + ' 字节'],
        }),
        h('pre', {
          style: {
            margin: 0, padding: '12px 16px 0', fontFamily: MONO, fontSize: 12,
            lineHeight: 1.55, color: INK, whiteSpace: 'pre',
          },
        }, lines),
        more && h('div', { style: { padding: '8px 16px 24px' } }, h('button', {
          type: 'button',
          onClick: () => { setStep(value => value + 1) },
          style: {
            font: 'inherit', fontSize: 12, color: INK, background: 'transparent',
            border: '1px solid ' + HAIRLINE, borderRadius: 6, padding: '4px 10px',
            cursor: 'pointer',
          },
        }, '显示更多（到 ' + Math.min(bytes.length, steps[index + 1]) + ' 字节）')),
        !more && h('div', { style: { padding: '8px 16px 24px', fontSize: 12, color: MUTED } },
          '十六进制只读视图；『在应用中打开』可用系统程序处理该文件。'))
    }

    /** Font specimen loaded through FontFace. */
    function FontBody({ content, resourceAddress }) {
      const bytes = content !== undefined && content.kind === 'bytes' ? content.data : undefined
      const [family, setFamily] = useState(undefined)
      const [failure, setFailure] = useState(undefined)
      const faceRef = useRef(undefined)
      useEffect(() => {
        if (bytes === undefined) return undefined
        setFamily(undefined)
        setFailure(undefined)
        const name = 'dsh-preview-font-' + Math.random().toString(36).slice(2)
        let alive = true
        let face
        try {
          const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          face = new FontFace(name, copy)
        } catch (error) {
          setFailure(String(error && error.message ? error.message : error))
          return undefined
        }
        face.load().then((loaded) => {
          if (!alive) return
          faceRef.current = loaded
          document.fonts.add(loaded)
          setFamily(name)
        }).catch((error) => {
          if (!alive) return
          setFailure(String(error && error.message ? error.message : error))
        })
        return () => {
          alive = false
          const added = faceRef.current
          faceRef.current = undefined
          if (added !== undefined) {
            try { document.fonts.delete(added) } catch (error) { /* font registry already released */ }
          }
        }
      }, [bytes])
      if (bytes === undefined) return null
      const sizes = [14, 18, 24, 32, 44]
      return h(React.Fragment, null,
        h(MetaRow, { items: [nameOf(resourceAddress), bytes.length + ' 字节', family === undefined ? '加载中…' : '已加载'] }),
        failure !== undefined && h('p', {
          style: { margin: '12px 16px', fontSize: 13, color: MUTED },
        }, '这个字体无法在浏览器里加载：' + failure),
        family !== undefined && h('div', { style: { padding: '12px 16px 24px', fontFamily: '"' + family + '"' } },
          sizes.map((size) => h('div', {
            key: size,
            style: {
              fontSize: size, lineHeight: 1.45, color: INK, marginBottom: 10,
              borderBottom: '1px solid ' + HAIRLINE, paddingBottom: 8,
            },
          }, '永和九年，岁在癸丑 — AaBbCc 0123456789 !@#$%&*()'))))
    }

    /** Size select used by the preferences page. */
    function Choice({ value, options, onChange }) {
      return h('select', {
        value,
        onChange: (event) => { onChange(Number(event.target.value)) },
        style: {
          font: 'inherit', fontSize: 13, color: INK, background: 'transparent',
          border: '1px solid ' + HAIRLINE, borderRadius: 6, padding: '4px 8px',
        },
      }, options.map(([size, label]) => h('option', { key: size, value: size }, label)))
    }

    /** Preferences page registered in Settings. */
    function SettingsPage() {
      const [draft, setDraft] = useState(settings)
      const [saved, setSaved] = useState(false)
      const patch = (values) => {
        setDraft((value) => ({ ...value, ...values }))
        setSaved(false)
      }
      const row = (label, control) => h('div', {
        style: {
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
          padding: '10px 0', borderBottom: '1px solid ' + HAIRLINE,
        },
      }, h('span', { style: { fontSize: 13, color: INK } }, label), control)
      const toggle = (key, label) => h('input', {
        type: 'checkbox',
        'aria-label': label,
        checked: draft[key],
        onChange: (event) => { patch({ [key]: event.target.checked }) },
      })
      return h('div', { style: { padding: '8px 20px 24px', maxWidth: 620 } },
        h('p', { style: { margin: '8px 0 4px', fontSize: 12, color: MUTED } },
          '右侧栏文件预览的视图与规模偏好。视图族开关保存后需刷新页面生效；其余立即生效。'),
        row('启用「文本（老编码兼容）」', toggle('text', '启用「文本（老编码兼容）」')),
        row('启用「十六进制」', toggle('binary', '启用「十六进制」')),
        row('启用「字体预览」', toggle('font', '启用「字体预览」')),
        row('文本最多显示', h(Choice, {
          value: draft.textLimit,
          options: [[1000000, '100 万字符'], [2000000, '200 万字符'], [5000000, '500 万字符']],
          onChange: (value) => { patch({ textLimit: value }) },
        })),
        row('十六进制初始窗口', h(Choice, {
          value: draft.hexStart,
          options: [[4096, '4 KiB'], [16384, '16 KiB'], [65536, '64 KiB']],
          onChange: (value) => { patch({ hexStart: value }) },
        })),
        row('十六进制最大窗口', h(Choice, {
          value: draft.hexMax,
          options: [[262144, '256 KiB'], [1048576, '1 MiB'], [4194304, '4 MiB']],
          onChange: (value) => { patch({ hexMax: value }) },
        })),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, paddingTop: 16 } },
          h('button', {
            type: 'button',
            onClick: () => {
              const next = normalizeSettings(draft)
              try {
                window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
              } catch (error) {
                // Storage blocked or full: keep the value for this page's lifetime only.
              }
              settings = next
              setDraft(next)
              setSaved(true)
            },
            style: {
              font: 'inherit', fontSize: 13, color: '#FFFFFF', cursor: 'pointer',
              background: 'var(--dsw-alias-brand-primary, #3B6FE0)',
              border: 'none', borderRadius: 6, padding: '6px 14px',
            },
          }, '保存'),
          saved && h('span', { style: { fontSize: 12, color: MUTED } }, '已保存')))
    }

    /** Renderers this bundle contributes, in registration order. */
    const DEFINITIONS = [
      {
        id: TEXT_ID,
        family: 'text',
        extensions: TEXT_EXTENSIONS,
        title: '文本（老编码兼容）',
        wrap: true,
        binary: false,
        // The code viewer's suffix list overlaps this family, so the text viewer
        // must outrank it; the other two have no competitor and stay additive.
        band: 'extension',
        body: TextBody,
      },
      {
        id: BINARY_ID,
        family: 'binary',
        extensions: BINARY_EXTENSIONS,
        title: '十六进制',
        wrap: false,
        binary: true,
        band: 'builtin',
        body: HexBody,
      },
      {
        id: FONT_ID,
        family: 'font',
        extensions: FONT_EXTENSIONS,
        title: '字体预览',
        wrap: false,
        binary: true,
        band: 'builtin',
        body: FontBody,
      },
    ]

    return {
      inject: ['slots', 'documentPreviews'],
      apply(ctx) {
        for (const definition of DEFINITIONS) {
          if (settings[definition.family] !== true) continue
          ctx.effect(() => ctx.documentPreviews.register({
            id: definition.id,
            extensions: definition.extensions,
            ...(definition.binary ? { binaryExtensions: definition.extensions } : {}),
            priority: definition.band,
            loading: 'bytes-complete',
            wrap: definition.wrap,
            title: () => definition.title,
          }), 'universal-preview: definition ' + definition.id)
          ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
            { name: 'sidebar.right.tab.document', key: definition.id },
            definition.body,
          )), 'universal-preview: body ' + definition.id)
        }
        // The preferences page stays registered even when a family is disabled,
        // so the reader can turn it back on.
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: 'universal-preview', order: 45, label: '通用文件预览' },
          SettingsPage,
        )), 'universal-preview: settings section')
      },
    }
  },
})

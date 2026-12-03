import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const browser = [process.env.CALENDAR_TEST_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find(file => file && fs.existsSync(file))
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

// Bundle the actual editor with real React. Only unrelated controls and external
// services are replaced: the test cannot write to Supabase or generate embeddings.
function fixtureBundle() {
  const modules = new Map()
  const packageFile = (name, file) => path.join(path.dirname(require.resolve(`${name}/package.json`)), file)
  const production = {
    react: packageFile('react', 'cjs/react.production.js'),
    'react/jsx-runtime': packageFile('react', 'cjs/react-jsx-runtime.production.js'),
    'react-dom': packageFile('react-dom', 'cjs/react-dom.production.js'),
    'react-dom/client': packageFile('react-dom', 'cjs/react-dom-client.production.js'),
    scheduler: packageFile('scheduler', 'cjs/scheduler.production.js'),
  }
  const mocks = {
    'next/navigation': 'exports.useRouter = () => ({ refresh() { window.calls.refreshes++ } })',
    'lucide-react': 'exports.ExternalLink = () => null',
    '@/app/admin/academic-year/actions': 'exports.saveCalendar = async input => { window.calls.saves++; return { ok: true, calendar: { ...window.calendar, ...input, published: true, indexed_chunks: 1, revision: input.revision + 1 } } }',
    '@/components/admin/campus-map-image-controls': 'exports.CampusMapImageControls = () => null',
    '@/components/ui/button': 'const React = require("react"); exports.Button = props => React.createElement("button", props); exports.buttonVariants = () => ""',
    '@/lib/datetime': 'exports.formatDate = value => value',
  }
  function add(id, code) {
    if (modules.has(id)) return
    modules.set(id, '')
    const rewritten = code.replace(/require\((['"])([^'"]+)\1\)/g, (_, quote, name) => {
      const dependency = name in mocks ? name : production[name] ?? require.resolve(name, { paths: [path.dirname(id)] })
      add(dependency, name in mocks ? mocks[name] : fs.readFileSync(dependency, 'utf8'))
      return `require(${JSON.stringify(dependency)})`
    })
    modules.set(id, rewritten)
  }
  const editor = path.join(root, 'components/admin/academic-year-manager.tsx')
  add(editor, ts.transpileModule(fs.readFileSync(editor, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText)
  for (const name of ['react', 'react-dom/client']) add(production[name], fs.readFileSync(production[name], 'utf8'))
  return `(() => {
    const process = { env: { NODE_ENV: 'production' } };
    const factories = { ${[...modules].map(([id, code]) => `${JSON.stringify(id)}: function(require,module,exports){\n${code}\n}`).join(',\n')} };
    const cache = {};
    function load(id) { if (cache[id]) return cache[id].exports; const loaded = cache[id] = { exports: {} }; factories[id](load, loaded, loaded.exports); return loaded.exports }
    const React = load(${JSON.stringify(production.react)});
    const { createRoot } = load(${JSON.stringify(production['react-dom/client'])});
    const { AcademicYearManager } = load(${JSON.stringify(editor)});
    window.calls = { saves: 0, refreshes: 0 };
    window.calendar = { id: 'calendar', label: '2026-2027', active: true, archived: false, published: true, revision: 1, indexed_chunks: 1, embedded_chunks: 0, image_path: null, image_updated_at: null, updated_at: '2026-11-30T00:00:00Z', content: Array.from({ length: 600 }, (_, i) => 'Event ' + String(i).padStart(4, '0') + ': ' + 'Academic calendar details '.repeat(8)).join('\\n') };
    createRoot(document.getElementById('root')).render(React.createElement(AcademicYearManager, { calendar: window.calendar, timezone: 'Asia/Manila' }));
  })()`
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url), pending = new Map()
    let sequence = 0
    socket.addEventListener('error', reject, { once: true })
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data)
      const handler = pending.get(message.id)
      if (!handler) return
      pending.delete(message.id)
      if (message.error) handler.reject(new Error(message.error.message))
      else handler.resolve(message.result)
    })
    socket.addEventListener('open', () => resolve({ socket, send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        const id = ++sequence
        pending.set(id, { resolve, reject })
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      })
    } }), { once: true })
  })
}

test('long calendar editing keeps page scroll, internal scroll, caret and focus stable', { skip: !browser && 'No local Chromium browser; set CALENDAR_TEST_BROWSER to run.', timeout: 60000 }, async t => {
  const bundle = fixtureBundle()
  const html = `<!doctype html><html><head><style>
    body { margin: 0; font: 14px/24px Arial; } main { max-width: 1100px; margin: auto; padding: 20px; }
    .spacer { height: 1000px; } textarea { display: block; width: 100%; box-sizing: border-box; padding: 12px; font: 14px/24px Arial; }
    [class~="h-[500px]"] { height: 500px; } [class~="min-h-90"] { min-height: 360px; } [class~="min-h-60"] { min-height: 240px; }
    [class~="resize-y"] { resize: vertical; } [class~="overflow-y-auto"] { overflow-y: auto; } [class~="overscroll-y-contain"] { overscroll-behavior-y: contain; }
  </style></head><body><div class="spacer"></div><main id="root"></main><div class="spacer"></div><script src="/bundle.js"></script></body></html>`
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', request.url === '/bundle.js' ? 'application/javascript' : 'text/html')
    response.end(request.url === '/bundle.js' ? bundle : html)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-calendar-scroll-'))
  const child = spawn(browser, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true })
  let cdp
  try {
    const activePort = path.join(profile, 'DevToolsActivePort')
    let address
    for (let i = 0; i < 100; i++) {
      try {
        const lines = fs.readFileSync(activePort, 'utf8').trim().split(/\r?\n/)
        if (lines[0] && lines[1]) { address = lines; break }
      } catch (error) { if (!['ENOENT', 'EBUSY'].includes(error.code)) throw error }
      await pause(100)
    }
    assert.ok(address, 'isolated browser starts with a debugging port')
    const [port, endpoint] = address
    cdp = await connect(`ws://127.0.0.1:${port}${endpoint}`)
    const { targetId } = await cdp.send('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}` })
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
    const send = (method, params) => cdp.send(method, params, sessionId)
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      assert.equal(result.exceptionDetails, undefined, JSON.stringify(result.exceptionDetails))
      return result.result.value
    }
    for (let i = 0; i < 100; i++) { if (await evaluate('!!document.getElementById("calendar-text")')) break; await pause(50) }
    const settle = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    const snapshot = () => evaluate(`(() => { const e = document.getElementById('calendar-text'); return { page: scrollY, scroll: e.scrollTop, caret: e.selectionStart, end: e.selectionEnd, height: e.getBoundingClientRect().height, focused: document.activeElement === e, sameNode: window.originalEditor === e, calls: window.calls } })()`)
    const backspace = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
    }
    for (const width of [1280, 390]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      for (const row of [300, 550]) {
        await evaluate(`(() => {
          const e = document.getElementById('calendar-text'); window.originalEditor = e;
          const line = 'Event ' + String(${row}).padStart(4, '0') + ': ';
          const position = e.value.indexOf(line) + 130;
          e.focus({ preventScroll: true }); e.setSelectionRange(position, position);
          const top = e.getBoundingClientRect().top + scrollY;
          if (e.scrollHeight <= e.clientHeight) window.scrollTo(0, top + e.scrollHeight * ${row / 600} - 200);
          else { window.scrollTo(0, top - 100); e.scrollTop = e.scrollHeight * ${row / 600} - 200; }
        })()`)
        await settle()
        const before = await snapshot()
        for (let i = 0; i < 40; i++) await backspace()
        await settle()
        const after = await snapshot()
        t.diagnostic(`${width}px, row ${row}: page ${before.page}→${after.page}, editor ${before.scroll}→${after.scroll}, height ${before.height}→${after.height}`)
        assert.equal(after.page, before.page, 'Backspace must not scroll the parent page')
        assert.equal(after.scroll, before.scroll, 'Backspace preserves the editor viewport')
        assert.equal(after.caret, before.caret - 40)
        assert.equal(after.end, after.caret)
        assert.equal(after.height, 500)
        assert.ok(after.focused && after.sameNode, 'typing retains the same focused DOM node')
        assert.deepEqual(after.calls, { saves: 0, refreshes: 0 })
        const pasted = ' Pasted academic calendar information '
        await send('Input.insertText', { text: pasted })
        await settle()
        const inserted = await snapshot()
        assert.equal(inserted.caret, after.caret + pasted.length)
        assert.equal(inserted.page, before.page)
        assert.equal(inserted.scroll, before.scroll)
        assert.ok(inserted.focused && inserted.sameNode)
      }
    }
    await evaluate('document.getElementById("calendar-text").style.height = "620px"')
    await backspace()
    await settle()
    assert.equal((await snapshot()).height, 620, 'typing does not reset a manual vertical resize')
    assert.deepEqual((await snapshot()).calls, { saves: 0, refreshes: 0 })
    await evaluate('document.querySelector("button[type=submit]").click()')
    await settle()
    assert.deepEqual((await snapshot()).calls, { saves: 1, refreshes: 1 }, 'only Save Changes saves and refreshes')
  } finally {
    if (cdp) { await cdp.send('Browser.close').catch(() => {}); cdp.socket.close() }
    child.kill()
    await new Promise(resolve => server.close(resolve))
    // Verify the resolved target before recursively removing this test's isolated profile.
    assert.equal(path.dirname(path.resolve(profile)), path.resolve(os.tmpdir()))
    assert.ok(path.basename(profile).startsWith('campus-calendar-scroll-'))
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }) } catch { /* Chromium may briefly retain a Windows file lock. */ }
  }
})

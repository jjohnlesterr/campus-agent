// Voice features of the public assistant (browser Web Speech API), with the browser APIs mocked:
// spoken text for answers, voice and language choice, the one-at-a-time read-aloud player, the
// speech-recognition hook (start / stop / cancel / errors / fallbacks), and how the composer and
// the public chat use them. No microphone, audio, network or AI calls.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../', import.meta.url))
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
const React = nodeRequire('react')
const { renderToStaticMarkup } = nodeRequire('react-dom/server')
const h = React.createElement

function load(relative, mocks = {}) {
  const filename = path.join(root, relative)
  const code = ts.transpileModule(read(relative), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const loaded = { exports: {} }
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(
    (id) => (id in mocks ? mocks[id] : nodeRequire(id)), loaded, loaded.exports,
  )
  return loaded.exports
}

const answerTypes = load('lib/ai/answer-types.ts')
const speechText = load('lib/speech/speech-text.ts', { '@/lib/ai/answer-types': answerTypes })

// ---------- Spoken text ----------

test('Markdown is read as plain sentences: no symbols, URLs or citation markers', () => {
  const spoken = speechText.markdownToSpeech(
    '## Payment\n**Pay** at the _Treasury_ [1].\n- Bring your [assessment form](https://wup.edu.ph/form) [^2]\n- See https://wup.edu.ph/fees for details 【3†source】\n1. Get a `queue` number (source 4)\n> Note: Cash only',
  )
  assert.equal(spoken, 'Payment. Pay at the Treasury. Bring your assessment form. See for details. Get a queue number. Note: Cash only.')
  assert.doesNotMatch(spoken, /https?:|www\.|\*|_|#|\[|\]|【|`/)
})

test('tables are read row by row with their column names', () => {
  const spoken = speechText.markdownToSpeech('Fees for 2026:\n\n| Fee | Amount |\n| --- | ---: |\n| Tuition | ₱500 per unit |\n| **Library** | ₱300 |')
  assert.equal(spoken, 'Fees for 2026: Fee: Tuition, Amount: ₱500 per unit. Fee: Library, Amount: ₱300.')
})

const answer = {
  status: 'partial',
  summary: 'To fix an INC, complete the requirement within one year [1].',
  steps: ['1. Get a completion form from the **Registrar**.', 'Step 2: Submit it to your instructor.'],
  requirements: ['Completion form', 'Official receipt (see https://wup.edu.ph/pay)'],
  details: '- The fee is paid at the Treasury.',
  gaps: 'The sources do not state the fee amount.',
  sources: [{ label: 'Student Handbook 2026 — Section 5.3', documentTitle: 'Student Handbook', pageNumber: null, sectionTitle: null, url: 'https://wup.edu.ph/handbook' }],
}

test('an answer is read in the order it is shown, with headings and numbered steps', () => {
  assert.equal(
    speechText.answerToSpeech(answer),
    'To fix an INC, complete the requirement within one year. Steps. Step 1. Get a completion form from the Registrar. Step 2. Submit it to your instructor. ' +
      'Requirements. Completion form. Official receipt. Good to know. The fee is paid at the Treasury. The sources do not state the fee amount. ' +
      'Source: Student Handbook 2026 — Section 5.3.',
  )
  // Reading aloud never changes the answer that is displayed.
  assert.equal(answer.steps[0], '1. Get a completion form from the **Registrar**.')
  const notFound = { ...answer, status: 'not_found', summary: "I couldn't find a verified university source for this yet." }
  assert.equal(speechText.answerToSpeech(notFound), "I couldn't find a verified university source for this yet.")
})

test('long text is split into short pieces at sentence ends, losing nothing', () => {
  const text = Array.from({ length: 12 }, (_, i) => `Sentence number ${i + 1} explains one more part of the enrollment process.`).join(' ')
  const chunks = speechText.chunkForSpeech(text, 120)
  assert.ok(chunks.length > 1 && chunks.every((c) => c.length <= 120))
  assert.equal(chunks.join(' '), text)
  const oneLong = 'word '.repeat(100).trim()
  assert.ok(speechText.chunkForSpeech(oneLong, 50).every((c) => c.length <= 50))
  assert.deepEqual(speechText.chunkForSpeech('   '), [])
})

test('the response language picks the voice: Filipino when available, else English (PH first)', () => {
  assert.equal(speechText.detectSpeechLanguage('Paano mag-enroll sa WU-P? Kailangan mo ang mga dokumento.'), 'fil-PH')
  assert.equal(speechText.detectSpeechLanguage('Pumunta ka sa Registrar para sa enrollment form.'), 'fil-PH', 'Taglish')
  assert.equal(speechText.detectSpeechLanguage('Go to the Registrar to get your enrollment form.'), 'en-PH')
  assert.equal(speechText.detectSpeechLanguage(''), 'en-PH')

  const v = (lang, name, localService = false) => ({ lang, name, localService, default: false })
  const voices = [v('en-US', 'US'), v('en-GB', 'UK'), v('en_PH', 'Philippines'), v('fil-PH', 'Filipino'), v('es-ES', 'Spanish')]
  assert.equal(speechText.pickVoice(voices, 'fil-PH').name, 'Filipino')
  assert.equal(speechText.pickVoice(voices, 'en-PH').name, 'Philippines', 'underscored tags are understood')
  assert.equal(speechText.pickVoice([v('tl-PH', 'Tagalog'), v('en-US', 'US')], 'fil-PH').name, 'Tagalog')
  assert.equal(speechText.pickVoice([v('en-US', 'Remote'), v('en-US', 'Local', true)], 'fil-PH').name, 'Local', 'no Filipino voice: English, local voices first')
  assert.equal(speechText.pickVoice([v('es-ES', 'Spanish')], 'en-PH'), null, 'browser default')
})

test('recognition offers English and Filipino with fallbacks; transcripts keep typed text', () => {
  assert.deepEqual(speechText.VOICE_LANGUAGES.map((l) => l.code), ['en-PH', 'fil-PH'])
  assert.deepEqual(speechText.recognitionLanguages('fil-PH'), ['fil-PH', 'tl-PH'])
  assert.deepEqual(speechText.recognitionLanguages('en-PH'), ['en-PH', 'en-US'])
  assert.equal(speechText.mergeTranscript('For BSIT,  ', ' how do I   enroll '), 'For BSIT, how do I enroll')
  assert.equal(speechText.mergeTranscript('', 'paano mag-enroll'), 'paano mag-enroll')
  assert.equal(speechText.mergeTranscript('typed', '   '), 'typed')
  assert.equal(speechText.mergeTranscript('a', 'b'.repeat(2000)).length, 1000, 'the text box limit holds')
})

// ---------- Read aloud: one answer at a time ----------

function mockSynthesis({ voices = [] } = {}) {
  const spoken = []
  const listeners = {}
  const synth = {
    paused: false,
    queue: [],
    cancelled: 0,
    getVoices: () => voices,
    speak(u) { this.queue.push(u); spoken.push(u) },
    cancel() { this.cancelled += 1; const q = this.queue; this.queue = []; for (const u of q) u.onerror?.({ error: 'interrupted' }) },
    resume() { this.paused = false },
  }
  class Utterance { constructor(text) { this.text = text; this.lang = ''; this.voice = null } }
  globalThis.window = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Utterance,
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn) },
  }
  globalThis.SpeechSynthesisUtterance = Utterance
  return { synth, spoken, fire: (type) => (listeners[type] ?? []).forEach((fn) => fn()) }
}
function clearWindow() {
  delete globalThis.window
  delete globalThis.SpeechSynthesisUtterance
}
const loadPlayer = () => load('lib/speech/read-aloud.ts', { '@/lib/speech/speech-text': speechText })

test('read aloud speaks only when asked, one answer at a time, and stops cleanly', () => {
  const { synth, spoken, fire } = mockSynthesis({ voices: [{ lang: 'fil-PH', name: 'Filipino', localService: true, default: false }, { lang: 'en-US', name: 'US', localService: true, default: false }] })
  try {
    const player = loadPlayer()
    const changes = []
    player.subscribeReadAloud(() => changes.push(player.getSpeakingId()))
    assert.equal(player.getSpeakingId(), null, 'nothing plays by itself')

    assert.equal(player.readAloud('a1', 'Go to the Registrar. Bring your form.'), true)
    assert.equal(player.getSpeakingId(), 'a1')
    assert.equal(spoken[0].voice.name, 'US', 'English answer, English voice')

    // Starting another answer stops the first: never two at once.
    player.readAloud('a2', 'Pumunta ka sa Registrar at dalhin ang iyong form.')
    assert.equal(player.getSpeakingId(), 'a2')
    assert.equal(synth.queue.every((u) => u.voice.name === 'Filipino'), true, 'only the second answer is queued, in a Filipino voice')

    // The old answer's events are ignored; the new one ends normally.
    spoken[0].onend?.()
    assert.equal(player.getSpeakingId(), 'a2')
    synth.queue.at(-1).onend()
    assert.equal(player.getSpeakingId(), null)

    player.readAloud('a3', 'One more answer.')
    player.stopReadAloud()
    assert.equal(player.getSpeakingId(), null)
    assert.ok(synth.cancelled >= 3)

    // Leaving the page stops playback.
    player.readAloud('a4', 'Still talking.')
    fire('pagehide')
    assert.equal(player.getSpeakingId(), null)
    assert.deepEqual(changes, ['a1', 'a2', null, 'a3', null, 'a4', null], 'switching answers never flickers to stopped')

    // A real playback error ends it; nothing to read starts nothing.
    player.readAloud('a5', 'Breaks.')
    synth.queue[0].onerror({ error: 'synthesis-failed' })
    assert.equal(player.getSpeakingId(), null)
    assert.equal(player.readAloud('a6', '   '), false)
  } finally {
    clearWindow()
  }
})

test('without speech synthesis, read aloud reports unsupported and does nothing', () => {
  clearWindow()
  const player = loadPlayer()
  assert.equal(player.isReadAloudSupported(), false)
  assert.equal(player.readAloud('a1', 'Hello.'), false)
  assert.doesNotThrow(() => player.stopReadAloud())
})

// ---------- Speech recognition hook (mocked React + mocked SpeechRecognition) ----------

/** A small hook runner: enough of React's hooks to run the hook and its effects without a DOM. */
function renderHook() {
  const slots = []
  let effects = []
  let result
  let rendering = false
  let again = false
  const react = {
    useState(init) {
      const k = cursor++
      if (!(k in slots)) slots[k] = { value: typeof init === 'function' ? init() : init }
      const slot = slots[k]
      return [slot.value, (next) => { const v = typeof next === 'function' ? next(slot.value) : next; if (v !== slot.value) { slot.value = v; render() } }]
    },
    useRef(init) { const k = cursor++; if (!(k in slots)) slots[k] = { current: init }; return slots[k] },
    useCallback: (fn) => { cursor++; return fn },
    useSyncExternalStore: (_subscribe, get) => { cursor++; return get() },
    useEffect(fn, deps) { const k = cursor++; effects.push([k, fn, deps]) },
  }
  react.useLayoutEffect = react.useEffect
  let cursor = 0
  function render() {
    if (rendering) { again = true; return }
    rendering = true
    do {
      again = false
      cursor = 0
      effects = []
      result = hook()
      for (const [k, fn, deps] of effects) {
        const slot = (slots[`e${k}`] ??= {})
        if (deps && slot.deps && deps.length === slot.deps.length && deps.every((d, i) => Object.is(d, slot.deps[i]))) continue
        slot.cleanup?.()
        slot.deps = deps
        slot.cleanup = fn()
      }
    } while (again)
    rendering = false
  }
  let hook
  return {
    react,
    mount(fn) { hook = fn; render() },
    get current() { return result },
    rerender: render,
    unmount() { for (const key of Object.keys(slots)) if (key.startsWith('e')) slots[key].cleanup?.() },
  }
}

function mockRecognition({ unsupportedLanguages = [] } = {}) {
  const instances = []
  class FakeRecognition {
    constructor() { this.started = false; this.stopped = false; this.aborted = false; instances.push(this) }
    start() { if (this.started) throw new Error('InvalidStateError: already started'); this.started = true; queueMicrotask(() => { if (unsupportedLanguages.includes(this.lang)) { this.onerror?.({ error: 'language-not-supported' }); this.onend?.() } else this.onstart?.() }) }
    stop() { this.stopped = true; this.onend?.() }
    abort() { this.aborted = true; this.onerror?.({ error: 'aborted' }); this.onend?.() }
    say(...parts) { this.onresult?.({ results: parts.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal })) }) }
    fail(error) { this.onerror?.({ error }); this.onend?.() }
  }
  globalThis.window = { webkitSpeechRecognition: FakeRecognition }
  return instances
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

function mountVoice(lang = 'en-PH') {
  const harness = renderHook()
  const { useSpeechRecognition, VOICE_ERRORS } = load('hooks/use-speech-recognition.ts', { react: harness.react, '@/lib/speech/speech-text': speechText })
  const box = { text: 'For BSIT,', typed: '', events: [] }
  harness.mount(() =>
    useSpeechRecognition(lang, {
      onStart: () => { box.events.push('start'); box.typed = box.text },
      onTranscript: (t) => { box.text = speechText.mergeTranscript(box.typed, t) },
      onCancel: () => { box.events.push('cancel'); box.text = box.typed },
    }),
  )
  return { harness, box, VOICE_ERRORS }
}

test('the microphone starts only on request, shows the words in the box, and never sends', async () => {
  const instances = mockRecognition()
  try {
    const { harness, box } = mountVoice()
    assert.equal(instances.length, 0, 'no recognition (and no permission prompt) until asked')
    assert.equal(harness.current.supported, true)

    harness.current.start()
    assert.equal(harness.current.status, 'starting')
    await tick()
    assert.equal(harness.current.listening, true)
    const [rec] = instances
    assert.equal(rec.lang, 'en-PH')
    assert.equal(rec.interimResults, true)
    assert.equal(rec.continuous, false)

    rec.say(['how do I', false])
    assert.equal(box.text, 'For BSIT, how do I', 'interim words appear after the typed text')
    rec.say(['how do I enroll', true])
    assert.equal(box.text, 'For BSIT, how do I enroll')

    harness.current.stop()
    assert.equal(rec.stopped, true)
    assert.equal(harness.current.listening, false)
    assert.equal(harness.current.error, null)
    assert.equal(box.text, 'For BSIT, how do I enroll', 'kept for review and editing; nothing is submitted')
  } finally {
    clearWindow()
  }
})

test('only one recognition session runs at a time; cancel discards the words', async () => {
  const instances = mockRecognition()
  try {
    const { harness, box } = mountVoice()
    harness.current.start()
    harness.current.start()
    await tick()
    harness.current.start()
    assert.equal(instances.length, 1, 'repeated presses do not open a second session')

    instances[0].say(['paano mag enroll', false])
    harness.current.cancel()
    assert.equal(instances[0].aborted, true)
    assert.equal(box.text, 'For BSIT,', 'the typed text is restored')
    assert.equal(harness.current.listening, false)
    assert.equal(harness.current.error, null, 'cancelling is not an error')
    instances[0].say(['late words', true])
    assert.equal(box.text, 'For BSIT,', 'words arriving after cancel are ignored')
    assert.deepEqual(box.events, ['start', 'cancel'])

    // A new session can start afterwards.
    harness.current.start()
    assert.equal(instances.length, 2)
  } finally {
    clearWindow()
  }
})

test('permission denial, no microphone, silence and network failures end listening with a clear message', async () => {
  const cases = [['not-allowed', 'not-allowed'], ['service-not-allowed', 'not-allowed'], ['audio-capture', 'audio-capture'], ['no-speech', 'no-speech'], ['network', 'network'], ['bad-grammar', 'other']]
  for (const [code, kind] of cases) {
    const instances = mockRecognition()
    try {
      const { harness, VOICE_ERRORS } = mountVoice()
      harness.current.start()
      await tick()
      instances[0].fail(code)
      assert.equal(harness.current.listening, false, code)
      assert.equal(harness.current.error, kind, code)
      assert.match(VOICE_ERRORS[kind], /type your question/, 'typing is always offered')
      harness.current.clearError()
      assert.equal(harness.current.error, null)
    } finally {
      clearWindow()
    }
  }
})

test('Filipino falls back to tl-PH when fil-PH is not supported, then reports the language', async () => {
  let instances = mockRecognition({ unsupportedLanguages: ['fil-PH'] })
  try {
    const { harness } = mountVoice('fil-PH')
    harness.current.start()
    await tick()
    await tick()
    assert.deepEqual(instances.map((r) => r.lang), ['fil-PH', 'tl-PH'])
    assert.equal(harness.current.listening, true)
  } finally {
    clearWindow()
  }
  instances = mockRecognition({ unsupportedLanguages: ['fil-PH', 'tl-PH'] })
  try {
    const { harness } = mountVoice('fil-PH')
    harness.current.start()
    for (let i = 0; i < 4; i++) await tick()
    assert.equal(harness.current.listening, false)
    assert.equal(harness.current.error, 'language')
  } finally {
    clearWindow()
  }
})

test('unmounting aborts an active session; unsupported browsers keep typing only', async () => {
  const instances = mockRecognition()
  try {
    const { harness } = mountVoice()
    harness.current.start()
    await tick()
    harness.unmount()
    assert.equal(instances[0].aborted, true)
  } finally {
    clearWindow()
  }
  globalThis.window = {}
  try {
    const { harness } = mountVoice()
    assert.equal(harness.current.supported, false)
    harness.current.start()
    assert.equal(harness.current.listening, false)
  } finally {
    clearWindow()
  }
})

// ---------- Controls and wiring ----------

const passthrough = ({ children }) => h(React.Fragment, null, children)
const none = () => null
const tooltipMock = { Tooltip: { Root: passthrough, Trigger: ({ render }) => render, Portal: none, Positioner: none, Popup: none } }

function loadControls(readAloud = { supported: true, speaking: false, play() {}, stop() {} }) {
  return load('components/assistant/voice-controls.tsx', {
    '@base-ui/react/tooltip': tooltipMock,
    '@/hooks/use-read-aloud': { useReadAloud: () => readAloud },
    '@/lib/speech/speech-text': speechText,
  })
}

test('the composer shows language, microphone and (while listening) stop and cancel buttons with labels', () => {
  const { VoiceInputControls } = loadControls()
  const props = { lang: 'en-PH', onLangChange() {}, onStart() {}, onStop() {}, onCancel() {} }
  const idle = renderToStaticMarkup(h(VoiceInputControls, { ...props, listening: false }))
  assert.match(idle, /aria-label="Voice input language: English\. Switch to Filipino"/)
  assert.match(idle, /aria-label="Speak your question \(English\)"/)
  assert.match(idle, /text-muted-foreground/, 'neutral at rest')
  assert.match(idle, /hover:text-\[var\(--brand-green\)\]/, 'green on hover')
  assert.doesNotMatch(idle, /Stop listening|Cancel voice input/)

  const listening = renderToStaticMarkup(h(VoiceInputControls, { ...props, lang: 'fil-PH', listening: true }))
  assert.match(listening, /aria-label="Stop listening"[^>]*class="[^"]*voice-pulse/)
  assert.match(listening, /aria-label="Cancel voice input"/)
  assert.doesNotMatch(listening, /Speak your question/)
  assert.match(listening, /<button[^>]*disabled=""[^>]*aria-label="Voice input language: Filipino/, 'the language is fixed while listening')
})

test('finished answers get a Read aloud / Stop control, and none where speech synthesis is missing', () => {
  let played = null
  const idle = loadControls({ supported: true, speaking: false, play: (t) => { played = t }, stop() {} })
  const html = renderToStaticMarkup(h(idle.AnswerActions, { id: 't1', getText: () => 'Spoken text' }))
  assert.match(html, /aria-label="Read aloud"/)
  const speaking = loadControls({ supported: true, speaking: true, play() {}, stop() {} })
  assert.match(renderToStaticMarkup(h(speaking.AnswerActions, { id: 't1', getText: () => '' })), /aria-label="Stop reading aloud"[\s\S]*Reading aloud…/)
  const unsupported = loadControls({ supported: false, speaking: false, play() {}, stop() {} })
  assert.equal(renderToStaticMarkup(h(unsupported.AnswerActions, { id: 't1', getText: () => '' })), '')
  assert.equal(played, null, 'nothing is read until the button is pressed')
})

test('the composer keeps typing first: voice is opt-in, never auto-sends, and stops read-aloud', () => {
  const composer = read('components/assistant/question-composer.tsx')
  assert.match(composer, /const voiceOn = voice && speech\.supported/, 'no voice controls where the browser cannot listen')
  assert.match(composer, /onStart: \(\) => \{\s*stopReadAloud\(\)/, 'the microphone stops read-aloud')
  assert.match(composer, /speech\.cancel\(false\) \/\/ sending ends listening/)
  assert.match(composer, /readOnly=\{speech\.listening\}/)
  assert.match(composer, /e\.key === "Escape" && speech\.listening/)
  assert.doesNotMatch(composer, /onTranscript:[^\n]*send\(/, 'a transcript is never submitted by itself')
  assert.match(read('components/assistant/voice-controls.tsx'), /Speech may be processed by your browser's speech service\. No audio is saved\./)

  const view = read('components/public/public-chat-view.tsx')
  assert.equal(view.match(/<QuestionComposer[^>]*\bvoice\b/g).length, 2, 'both public composers offer voice')
  assert.match(view, /useEffect\(\(\) => \(\) => stopReadAloud\(\), \[active\?\.id\]\)/, 'changing or leaving the conversation stops read-aloud')
  assert.match(view, /turn\.answer\.status !== "error" && <AnswerActions id=\{turn\.id\}/)
  // The signed-in chat and demo keep their composer as it was.
  assert.doesNotMatch(read('components/assistant/chat-view.tsx'), /<QuestionComposer[^>]*\bvoice\b/)
})

test('voice features add no services, keys, storage or logging of speech', () => {
  const files = ['hooks/use-speech-recognition.ts', 'hooks/use-read-aloud.ts', 'lib/speech/read-aloud.ts', 'lib/speech/speech-text.ts', 'components/assistant/voice-controls.tsx']
  for (const file of files) {
    const source = read(file)
    assert.doesNotMatch(source, /fetch\(|localStorage|sessionStorage|supabase|console\.|MediaRecorder|getUserMedia|API_KEY|process\.env/, file)
  }
  const pkg = JSON.parse(read('package.json'))
  assert.equal(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((d) => /speech|voice|whisper|deepgram|elevenlabs/i.test(d)), false)
})

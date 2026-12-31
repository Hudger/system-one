// Runs the compiled demo against a local server: real curl, real config, real replies.
// Build first: blood build example.main --dev -o target/demo
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const demo = fileURLToPath(new URL('../target/demo', import.meta.url))

const answers = {
  model: 'jev-test',
  answers: {
    refund: { type: 'noul', noul: 0.97 },
    team: { type: 'choice', choice: 'billing', probabilities: { billing: 0.9, technical: 0.05, other: 0.05 }, confidence: 0.8 },
    urgency: { type: 'score', score: 1.25, probabilities: { 0: 0.1, 1: 0.55, 2: 0.35 } },
  },
  usage: { input_tokens: 40, output_tokens: 3 },
}

const reply = (response, status, body, headers = {}) => {
  response.writeHead(status, { 'content-type': 'application/json', ...headers })
  response.end(typeof body === 'string' ? body : JSON.stringify(body))
}

async function serve(handler) {
  const hits = []
  const server = createServer((request, response) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', chunk => (body += chunk))
    request.on('end', () => {
      hits.push({ method: request.method, path: request.url, headers: request.headers, body })
      handler(response, hits.length, request)
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const url = `http://127.0.0.1:${server.address().port}/v1/systemone`
  const close = () => new Promise(done => (server.closeAllConnections(), server.close(done)))
  return { url, hits, close }
}

function run(env, args = []) {
  return new Promise((done, failed) => {
    const child = spawn(demo, args, { env: { PATH: process.env.PATH, SYSTEM_ONE_MODEL: 'jev-test', ...env } })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => (stdout += chunk))
    child.stderr.on('data', chunk => (stderr += chunk))
    child.on('error', failed)
    child.on('close', code => done({ code, stdout, stderr }))
  })
}

test('sends one authenticated request and prints the typed answers', async () => {
  const server = await serve(response => reply(response, 200, answers))
  const message = 'Line one\nline "two" \\ three\ttab: café 🌱 @file ${x}'
  const key = 'k"e\\y $(id) %{http_code}'
  const result = await run({ SYSTEM_ONE_URL: server.url, SYSTEM_ONE_KEY: key }, [message])
  await server.close()

  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /model    jev-test\nrefund   0\.97\nteam     billing 0\.9\nurgency  1\.25\nusage    40 in, 3 out\n/)
  assert.equal(server.hits.length, 1)
  const [hit] = server.hits
  assert.equal(hit.method, 'POST')
  assert.equal(hit.path, '/v1/systemone')
  assert.equal(hit.headers.authorization, `Bearer ${key}`)
  assert.equal(hit.headers['content-type'], 'application/json')
  const sent = JSON.parse(hit.body)
  assert.equal(sent.model, 'jev-test')
  assert.equal(sent.state.message, message)
  assert.deepEqual(Object.keys(sent.questions), ['refund', 'team', 'urgency'])
})

test('sends a body far larger than curl 7.x and 8.1 allow on a config line, and removes its temporary file', async () => {
  const images = mkdtempSync(join(tmpdir(), 'system-one-img-'))
  const scratch = mkdtempSync(join(tmpdir(), 'system-one-tmp-'))
  const image = join(images, 'leaf.png')
  writeFileSync(image, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(80 * 1024, 0x61)]))
  const server = await serve(response => reply(response, 200, { model: 'm', answers: { visible: { type: 'noul', noul: 0.5 } } }))
  try {
    const result = await run({ SYSTEM_ONE_URL: server.url, TMPDIR: scratch }, ['--image', image, 'a leaf'])
    assert.equal(result.code, 0, result.stderr)
    assert.ok(server.hits[0].body.length > 100_000)
    const sent = JSON.parse(server.hits[0].body)
    assert.equal(sent.assets.photo.data_base64.length, Math.ceil(80 * 1024 + 4) / 3 * 4 | 0)
    assert.deepEqual(readdirSync(scratch), [])
  } finally {
    await server.close()
    rmSync(images, { recursive: true })
    rmSync(scratch, { recursive: true })
  }
})

test('does not retry when Retry-After is an HTTP date', async () => {
  const server = await serve(response =>
    reply(response, 429, { error: { message: 'slow down' } }, { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }))
  const result = await run({ SYSTEM_ONE_URL: server.url })
  await server.close()

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'demo: endpoint returned 429: slow down\n')
  assert.equal(server.hits.length, 1)
})

test('sends URL, header and key text that looks like an internal marker unchanged', async () => {
  const server = await serve(response => reply(response, 200, answers))
  const url = server.url.replace('/v1/systemone', '/v1/SYSTEM_ONE_BODY_PATH')
  const result = await run({ SYSTEM_ONE_URL: url, SYSTEM_ONE_KEY: 'SYSTEM_ONE_BODY_PATH' }, ['x'])
  await server.close()

  assert.equal(result.code, 0, result.stderr)
  assert.equal(server.hits[0].path, '/v1/SYSTEM_ONE_BODY_PATH')
  assert.equal(server.hits[0].headers.authorization, 'Bearer SYSTEM_ONE_BODY_PATH')
  assert.equal(JSON.parse(server.hits[0].body).state.message, 'x')
})

test('keeps the key out of every process argument', { skip: process.platform !== 'linux' }, async () => {
  const key = 'argv-canary-8c1f'
  let exposed = null
  let sawCurl = false
  const server = await serve(response => {
    for (const pid of readdirSync('/proc').filter(name => /^\d+$/.test(name))) {
      let line = ''
      try { line = readFileSync(`/proc/${pid}/cmdline`, 'utf8') } catch { continue }
      if (line.startsWith('curl\0') || line.includes('/curl\0')) sawCurl = true
      if (line.includes(key)) exposed = line
    }
    reply(response, 200, answers)
  })
  const result = await run({ SYSTEM_ONE_URL: server.url, SYSTEM_ONE_KEY: key })
  await server.close()

  assert.equal(result.code, 0, result.stderr)
  assert.equal(sawCurl, true)
  assert.equal(exposed, null)
})

test('waits as long as Retry-After says, then succeeds', async () => {
  const server = await serve((response, n) =>
    n === 1 ? reply(response, 429, { error: { message: 'slow down' } }, { 'retry-after': '1' }) : reply(response, 200, answers))
  const started = Date.now()
  const result = await run({ SYSTEM_ONE_URL: server.url })
  await server.close()

  assert.equal(result.code, 0, result.stderr)
  assert.equal(server.hits.length, 2)
  assert.ok(Date.now() - started >= 1000)
  assert.equal(server.hits[0].headers.authorization, undefined)
})

test('reports an error status with the endpoint message and never the key', async () => {
  const server = await serve(response => reply(response, 401, { detail: 'Invalid API key' }))
  const result = await run({ SYSTEM_ONE_URL: server.url, SYSTEM_ONE_KEY: 'do-not-print' })
  await server.close()

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'demo: endpoint returned 401: Invalid API key\n')
  assert.equal(result.stdout, '')
  assert.equal(server.hits.length, 1)
})

test('does not follow a redirect', async () => {
  const server = await serve((response, n) =>
    n === 1 ? reply(response, 307, '', { location: '/elsewhere' }) : reply(response, 200, answers))
  const result = await run({ SYSTEM_ONE_URL: server.url, SYSTEM_ONE_KEY: 'secret' })
  await server.close()

  assert.equal(result.code, 1)
  assert.match(result.stderr, /endpoint returned 307/)
  assert.equal(server.hits.length, 1)
})

test('times out once without retrying and removes its temporary file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'system-one-'))
  const server = await serve(() => {})
  const result = await run({ SYSTEM_ONE_URL: server.url, SYSTEM_ONE_TIMEOUT_MS: '400', TMPDIR: dir })
  await server.close()

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'demo: timed out waiting for the endpoint\n')
  assert.equal(server.hits.length, 1)
  assert.deepEqual(readdirSync(dir), [])
  rmSync(dir, { recursive: true })
})

test('names a refused connection', async () => {
  const server = await serve(() => {})
  await server.close()
  const result = await run({ SYSTEM_ONE_URL: server.url })

  assert.equal(result.code, 1)
  assert.equal(result.stderr, 'demo: transport failed: could not connect\n')
})

test('ignores proxy variables and curl configuration files', async () => {
  const home = mkdtempSync(join(tmpdir(), 'system-one-'))
  writeFileSync(join(home, '.curlrc'), 'proxy = "http://127.0.0.1:1"\n')
  const server = await serve(response => reply(response, 200, answers))
  const proxy = 'http://127.0.0.1:1'
  const result = await run({ SYSTEM_ONE_URL: server.url, HOME: home, CURL_HOME: home, http_proxy: proxy, HTTPS_PROXY: proxy, ALL_PROXY: proxy })
  await server.close()
  rmSync(home, { recursive: true })

  assert.equal(result.code, 0, result.stderr)
  assert.equal(server.hits.length, 1)
})

test('sends an image with its opt-in header and reads the box', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'system-one-'))
  const image = join(dir, 'leaf.png')
  writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]))
  const server = await serve(response => reply(response, 200, {
    model: 'jev-test',
    answers: {
      visible: { type: 'noul', noul: 0.9 },
      where: { type: 'box', box: { top: 0.1, bottom: 0.5, left: 0.2, right: 0.6 }, confidence: null },
    },
  }))
  const result = await run({ SYSTEM_ONE_URL: server.url }, ['--locate', image, 'the damaged leaf'])
  await server.close()
  rmSync(dir, { recursive: true })

  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /box      top 0\.1 left 0\.2 bottom 0\.5 right 0\.6\n/)
  assert.equal(server.hits[0].headers['typesafe-danger-zone-images'], 'true')
  const sent = JSON.parse(server.hits[0].body)
  assert.deepEqual(sent.state, ['photo'])
  assert.deepEqual(Object.keys(sent.questions), ['visible', 'where'])
  assert.deepEqual(sent.assets.photo, { type: 'image', format: 'png', data_base64: 'iVBORwD/' })
})

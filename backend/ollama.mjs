import { request } from 'node:http'
import { ApiError } from './vault.mjs'

// Fixed destination, no redirects, no proxy agent. No data is sent until
// this is invoked by an explicit model-list or generation request.
function loopback(path, body, signal) {
  return new Promise((resolve, reject) => {
    const timeout = AbortSignal.timeout(path === '/api/generate' ? 180000 : 6000)
    const req = request(
      {
        hostname: '127.0.0.1',
        port: 11434,
        path,
        agent: false,
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([signal, timeout]),
      },
      async (res) => {
        try {
          if (res.statusCode !== 200) throw new Error()
          const chunks = []
          let size = 0
          for await (const chunk of res) {
            if ((size += chunk.length) > 8 * 1024 * 1024) throw new Error()
            chunks.push(chunk)
          }
          resolve(JSON.parse(Buffer.concat(chunks).toString()))
        } catch {
          res.destroy()
          reject(new ApiError(502, 'model_unavailable'))
        }
      },
    )
    req.on('error', () => reject(new ApiError(503, 'offline')))
    req.end(body && JSON.stringify(body))
  })
}

function local(info) {
  return (
    info &&
    !info.remote_host &&
    !info.remote_model &&
    !info.error &&
    !/cloud/i.test([info.name, info.model, info.details?.parent_model].join(' '))
  )
}

export function createOllama(call = loopback) {
  let controller = new AbortController()
  async function models(signal) {
    const { models } = await call('/api/tags', undefined, signal)
    if (!Array.isArray(models)) throw new ApiError(502, 'model_unavailable')
    return models
      .filter(local)
      .map((item) => item.name)
      .filter(
        (name) => typeof name === 'string' && /^[a-z0-9][a-z0-9._\/-]*(?::[a-z0-9._-]+)?$/i.test(name),
      )
  }
  return {
    cancel() {
      controller.abort()
      controller = new AbortController()
    },
    async list() {
      return { models: await models(controller.signal) }
    },
    async generate({ model, prompt, json }) {
      const { signal } = controller
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 100000)
        throw new ApiError(400, 'invalid_data')
      if (!(await models(signal)).includes(model)) throw new ApiError(400, 'model_unavailable')
      // Re-check metadata at use time, including renamed cloud aliases.
      const info = await call('/api/show', { model }, signal)
      if (!local(info) || !info.capabilities?.includes('completion'))
        throw new ApiError(400, 'model_unavailable')
      if (signal.aborted) throw new ApiError(423, 'locked')
      const result = await call(
        '/api/generate',
        {
          model,
          prompt,
          stream: false,
          keep_alive: 0,
          format: json === true ? 'json' : undefined,
          options: { temperature: 0.2 },
        },
        signal,
      )
      if (signal.aborted) throw new ApiError(423, 'locked')
      if (
        !local(result) ||
        !result.done ||
        result.done_reason === 'length' ||
        typeof result.response !== 'string' ||
        !result.response.trim()
      )
        throw new ApiError(502, 'model_unavailable')
      return { response: result.response }
    },
  }
}

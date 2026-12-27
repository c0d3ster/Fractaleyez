import net from 'net'
import path from 'path'
import webpack from 'webpack'
import dotenv from 'dotenv'

// Load .env before EnvironmentPlugin reads process.env (client bundle is separate from the server (server/dev.ts)).
dotenv.config({ path: path.join(import.meta.dirname, '.env'), quiet: true })

const BUILD_DIR = path.join( import.meta.dirname, 'public' )
const APP_DIR = path.join( import.meta.dirname, 'src' )

const DEV_PORT = 3000
const DEV_PORT_TRIES = 20

const isFree = (port) => new Promise((resolve) => {
  const probe = net.createServer()
  probe.once('error', () => resolve(false))
  probe.once('listening', () => probe.close(() => resolve(true)))
  probe.listen(port)
})

// 3000 by default; when something else holds it, the next free port (3001, 3002, ...).
const findDevPort = async () => {
  for (let port = DEV_PORT; port < DEV_PORT + DEV_PORT_TRIES; port++) {
    if (await isFree(port)) return port
  }
  return DEV_PORT
}

// TypeScript and modern JS through babel, for the app and the worklet.
const scriptRule = {
  test: /\.(js|jsx|ts|tsx)$/,
  use: {
    loader: 'babel-loader',
    options: {
      presets: [
        '@babel/preset-env',
        '@babel/preset-react',
        '@babel/preset-typescript'
      ],
      plugins: [
        '@babel/plugin-proposal-class-properties',
        '@babel/plugin-proposal-optional-chaining',
        '@babel/plugin-proposal-nullish-coalescing-operator'
      ]
    }
  },
  // Transpile @clerk/* (optional chaining), @vercel/analytics (?? / modern syntax); skip other node_modules
  exclude: (modulePath) =>
    /node_modules/.test(modulePath) &&
    !/node_modules[\\/]@clerk/.test(modulePath) &&
    !/node_modules[\\/]@vercel[\\/]analytics/.test(modulePath)
}

// resolves directory to look for modules and resolves extensions
const resolve = {
  extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs'],
  modules: ['node_modules'],
  // Workspace packages (packages/*) export their TS source under this condition, so the
  // app builds them from source with no separate build step. Published consumers ignore it.
  // ONNX Runtime's condition picks its build that loads the .wasm from an address it is given (people-model.ts), instead of one that makes
  // webpack copy the 29 MB file into public/.
  conditionNames: ['@fractaleyez/source', 'onnxruntime-web-use-extern-wasm', '...'],
  // The light model's runtime has its loader built in, so it only needs its .wasm.
  alias: { 'onnxruntime-web/wasm$': path.join( import.meta.dirname, 'node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs' ) },
}

// The beatsense capture worklet is loaded by URL (audioWorklet.addModule), so it is its own bundle: /beatsense-worklet.js. It is its own
// compiler with `devServer: false` because the dev server adds its live-reload client and HMR runtime to every entry of the compilers it
// serves, and those throw in an AudioWorkletGlobalScope (no window, self or WebSocket) before the processor registers.
const workletConfig = {
  name: 'beatsense-worklet',
  entry: { 'beatsense-worklet': 'beatsense/worklet' },
  output: {
    path: BUILD_DIR,
    filename: '[name].js',
    publicPath: '/',
    // The worklet runs where there is no window or self.
    globalObject: 'globalThis',
  },
  module: { rules: [scriptRule] },
  resolve,
  devServer: false,
}

// The people mask on a photo, at /person-mask-check (docs/people-model.md): a page of the dev server only, never in a build. The server also
// has the model files at the addresses they have in the bucket, under /people-model-files/, so it works before they are uploaded: the
// runtime from node_modules, and the model from the PEOPLE_MODEL_PATH in the environment.
const CHECK_PAGE = '<!doctype html><meta charset="utf-8"><title>People mask check</title><script defer src="/person-mask-check.js"></script>'
const ORT_DIST = path.join( import.meta.dirname, 'node_modules/onnxruntime-web/dist' )

const addMaskCheck = (middlewares, { app }) => {
  app.get('/person-mask-check', (_req, res) => {
    res.type('html').send(CHECK_PAGE)
  })
  app.get(/^\/people-model-files\/.*?([^/]+)$/, (req, res) => {
    const name = req.params[0]
    const file = name.endsWith('.pack8') ? process.env.PEOPLE_MODEL_PATH : /^ort-wasm[\w.-]+$/.test(name) && path.join(ORT_DIST, name)
    if (!file) return res.sendStatus(404)
    res.sendFile(path.resolve(file), (error) => {
      if (error && !res.headersSent) res.sendStatus(404)
    })
  })
  return middlewares
}

// The worker's chunk stays one file: started from memory, it could not load a second one (worker-person-mask.ts names the chunk).
const MASK_WORKER_CHUNKS = ['person-mask-worker', 'light-mask-worker']

const createConfig = (devPort, isServing) => ({
  entry: {
    app: APP_DIR + '/index.tsx',
    ...(isServing && { 'person-mask-check': APP_DIR + '/visualization/person-mask/check-page.ts' }),
  },
  output:
  {
    path: BUILD_DIR,
    filename: '[name].js',
    publicPath: '/',
  },
  // must include modules for webpack to integrate with babel for es6 syntax
  module: {
    // The mask worker is started from its code held in memory (worker-code.ts), so webpack is told that WorkerCode is given a worker's file.
    parser: { javascript: { worker: ['WorkerCode from ./worker-code', '...'] } },
    rules: [
      scriptRule,
      // ONNX Runtime names its own file with `new URL` for a mode the app doesn't use, and webpack would copy that file into public/.
      { test: /[\\/]onnxruntime-web[\\/]dist[\\/]/, parser: { url: false } },
      {
        test: /\.css$/,
        use: [{
          loader: 'style-loader'
        },
        {
          loader: 'css-loader',
          options: {
            importLoaders: 1
          }
        },
        {
          loader: 'postcss-loader'
        }
        ]
      },
      // The light people model and the runtime that starts it (light-people-model.ts).
      { test: /\.(onnx|wasm)$/, type: 'asset/resource', generator: { filename: 'people-model/[name].[contenthash:8][ext]' } },
      {
        test: /\.(png|jpg)$/,
        type: 'asset/resource',
        generator: {
          filename: '[name][ext]'
        }
      },
      {
        test: /\.(woff|woff2|eot|ttf|svg)$/,
        type: 'asset',
        parser: {
          dataUrlCondition: {
            maxSize: 100000
          }
        }
      }
    ]
  },
  optimization: {
    splitChunks: { chunks: (chunk) => !chunk.canBeInitial() && !MASK_WORKER_CHUNKS.includes(chunk.name) },
  },
  devServer: {
    port: devPort,
    open: false,
    setupMiddlewares: addMaskCheck,
    proxy: [
      {
        context: ['/api'],
        target: 'http://localhost:8080'
      }
    ]
  },
  plugins: [
    new webpack.EnvironmentPlugin({ CLERK_PUBLISHABLE_KEY: '', FEATURE_FLAGS: '', R2_PUBLIC_URL: '' }),
  ],
  // resolves directory to look for modules and resolves extensions
  resolve,
})

// Only a dev-server run needs a port; a plain build skips the probe.
export default async (env) => {
  const isServing = Boolean(env && env.WEBPACK_SERVE)
  return [createConfig(isServing ? await findDevPort() : DEV_PORT, isServing), workletConfig]
}

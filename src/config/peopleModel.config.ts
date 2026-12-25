// The files behind People and Background regions, served from the public R2 bucket: the RF-DETR Seg Nano model, the ONNX Runtime files that
// run it, and their license notices. `pnpm upload-people-model` puts them there (docs/people-model.md).
//
// They are cached for a year and never overwritten, so a changed file needs a new version, which gives it a new key.

export type HostedFile = {
  /** Path in the bucket, after its public URL. */
  key: string
  /** Bytes. */
  size: number
  /** Lowercase hex. */
  sha256: string
  contentType: string
  /** How it is stored in the bucket. The browser unpacks it, so `size` and `sha256` are the unpacked file's. */
  encoding?: 'br'
  /** Bytes sent over the network, where that is less than `size`. The progress and `--verify` use it. */
  transferSize?: number
  /** The .onnx a .pack8 file turns into, which is what the browser keeps. */
  unpacked?: { size: number; sha256: string }
}

/** The start of the model file's own SHA-256: an export has no version number. */
export const MODEL_VERSION = '76b88edd35ed'

/** Must match `onnxruntime-web` in package.json, which is pinned exactly: its JavaScript only works with its own .wasm. */
export const ORT_VERSION = '1.31.1'

const MODEL_PREFIX = `models/rf-detr-seg-nano/${MODEL_VERSION}/`

/** The folder ONNX Runtime's files are in, ending in a slash. They keep their names, so this works as its `wasmPaths`. */
export const ORT_PREFIX = `runtime/onnxruntime-web/${ORT_VERSION}/`

const NOTICE_TYPE = 'text/plain; charset=utf-8'

export const PEOPLE_MODEL_FILES = {
  model: {
    // The FP16 model with its weights sent as 8 bits (pack8.ts), which is half the size.
    key: `${MODEL_PREFIX}seg-nano-fp16.pack8`,
    size: 31663728,
    sha256: '76b88edd35ed466fa8dc12bec10ab108cf5fd151281e1006038c19ad4f4b70f0',
    contentType: 'application/octet-stream',
    encoding: 'br',
    transferSize: 28_142_775,
    unpacked: { size: 61783588, sha256: 'cde005bc176f27ce2f8a759230b05c4648cb66fc6c1e5715d826bc8f0a078a2a' },
  },
  modelNotice: {
    key: `${MODEL_PREFIX}LICENSE.txt`,
    size: 11720,
    sha256: 'c2b42b55fbc2c85aa5686b77ee7de9d283ff22688cbfbe14612679f28c74d4c5',
    contentType: NOTICE_TYPE,
  },
  ortWasm: {
    key: `${ORT_PREFIX}br/ort-wasm-simd-threaded.asyncify.wasm`,
    size: 28747738,
    sha256: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec',
    contentType: 'application/wasm',
    encoding: 'br',
    transferSize: 4_182_412,
  },
  ortModule: {
    key: `${ORT_PREFIX}ort-wasm-simd-threaded.asyncify.mjs`,
    size: 53457,
    sha256: '59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302',
    contentType: 'text/javascript',
  },
  ortNotice: {
    key: `${ORT_PREFIX}LICENSE.txt`,
    size: 1320,
    sha256: 'd2939212d4523b134aa4e580b6e77abf4d644c122987f416e3f67a981991a752',
    contentType: NOTICE_TYPE,
  },
} as const satisfies Record<string, HostedFile>

export type PeopleModelFileId = keyof typeof PEOPLE_MODEL_FILES

/** A hosted file's full address, under the bucket's public URL. */
export const hostedFileUrl = (filesUrl: string, { key }: HostedFile): string => `${filesUrl.replace(/\/+$/, '')}/${key}`

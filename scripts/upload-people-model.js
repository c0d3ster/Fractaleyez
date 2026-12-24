// Uploads the people model, the ONNX Runtime files that run it and their license notices to R2 (docs/people-model.md).
//
//   pnpm upload-people-model <path to seg-nano-fp16.pack8> --dry-run   list each file's key, size and hash (needs no R2 keys)
//   pnpm upload-people-model <path to seg-nano-fp16.pack8>             upload what the bucket doesn't have yet
//   pnpm upload-people-model --verify                                 fetch every uploaded file as the app would
//
// Add --env=production for the production bucket. Idempotent: skips any key that's already present.
import './loadEnv.js'

import path from 'path'
import { parseArgs } from 'util'
import { readPeopleModelFiles, uploadMissing, verifyHosting } from '../server/services/peopleModelHosting.ts'
import { storageService } from '../server/services/StorageService.ts'

const USAGE = 'Usage: pnpm upload-people-model <path to seg-nano-fp16.pack8> [--dry-run], or pnpm upload-people-model --verify'

const run = async () => {
  const { values, positionals } = parseArgs({
    options: { 'dry-run': { type: 'boolean' }, verify: { type: 'boolean' } },
    allowPositionals: true,
  })

  if (values.verify) {
    if (values['dry-run'] || positionals.length > 0) throw new Error(USAGE)
    const ok = await verifyHosting((key) => storageService.buildPublicUrl(key), console.info)
    console.info(ok ? 'Every file is reachable' : 'Some files are not served as the app needs them')
    if (!ok) process.exitCode = 1
    return
  }

  if (positionals.length !== 1) throw new Error(USAGE)
  const files = readPeopleModelFiles(path.resolve(positionals[0]))

  if (values['dry-run']) {
    files.forEach(({ file }) => console.info(`${file.key}\n  ${file.size} bytes, SHA-256 ${file.sha256}, ${file.contentType}`))
    console.info(`Dry run: ${files.length} files match their pinned hashes, nothing uploaded`)
    return
  }

  const uploaded = await uploadMissing(files, storageService, console.info)
  console.info(`Done: ${uploaded.length} uploaded, ${files.length - uploaded.length} already there`)
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})

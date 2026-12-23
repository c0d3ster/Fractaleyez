# People model files

People and Background regions (`docs/prd/people-regions.md`) need a 62 MB model and the ONNX Runtime files that run it. They are served from the public R2 bucket, not from the repo or Vercel.

`src/config/peopleModel.config.ts` lists every file with its key, size, SHA-256 and content type. The app and the upload script both read it.

| File | Comes from | License |
| --- | --- | --- |
| `seg-nano-fp16.onnx` | A `browser-vision-bench` checkout, `public/models/` | Apache 2.0, `public/licenses/rf-detr.txt` |
| `ort-wasm-simd-threaded.asyncify.wasm` and `.mjs` | The `onnxruntime-web` package, pinned to an exact version | MIT, `public/licenses/onnxruntime-web.txt` |

Each license notice is uploaded as `LICENSE.txt` beside the files it covers.

## Uploading

Needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` and `R2_PUBLIC_URL` in `.env`. The dry run needs none of them, and the verify mode only `R2_PUBLIC_URL`.

1. List what would be uploaded:

   ```sh
   pnpm upload-people-model <path to seg-nano-fp16.onnx> --dry-run
   ```

2. Upload. Files already in the bucket are skipped, so a second run uploads nothing:

   ```sh
   pnpm upload-people-model <path to seg-nano-fp16.onnx>
   ```

3. Check that the bucket's CORS rule (Cloudflare dashboard, R2, the bucket, Settings, CORS Policy) allows `GET` from `https://www.fractaleyez.com` and `http://localhost:3000`. `fractaleyez.com` redirects to `www`, so it needs no entry. A Vercel preview or another dev port needs its own.

4. Verify. This downloads every file once per origin, about 180 MB in total, and checks the status, CORS, content type, cache life, size and SHA-256:

   ```sh
   pnpm upload-people-model --verify
   ```

If production uses another bucket, repeat steps 2 and 4 with `--env=production`, with that bucket's `R2_*` values in `.env.production`.

The script stops before uploading anything if a file's size or hash is not the pinned one.

## How the app loads them

`PeopleRegions` (`src/visualization/person-mask/`) starts the download as soon as a layer uses a region, from a region button or from a preset or shared link that uses one. `PeopleRegions.hold()` starts it before any layer uses a region: the loading screen on a preset link and a preset picked later both hold it, and show their look once it is ready.

`WorkerPersonMask` downloads the files in a worker when it is started, never before. The address comes from `R2_PUBLIC_URL` when the client is built, so Vercel builds need it set. Without it the mask fails with `no-address` and every region draws as Everywhere.

## Offline use

Once downloaded, the model and both runtime files stay in the browser's Cache Storage (`model-cache.ts`), in a cache named after their versions. A file is stored only when it is whole and its SHA-256 matches. Starting a new version's download deletes the old version's cache.

The browser asks the server for a worker's script each time the worker starts, so the app also holds the mask worker's code in memory (`worker-code.ts`). It fetches that shortly after startup, and only for viewers who have the model cached. From then on a region can be turned on with no network.

- Opening the app itself with no network does not work.
- After a release with a new model version, turn a region on once while online before a show with no network.
- The browser may clear the cache when the disk is nearly full. A private window loses it when it closes.

## Checking the mask on a photo

The dev server has a page that runs one photo through the worker and tints the people. It is not part of a build. It works before the upload, with the model from a `browser-vision-bench` checkout:

```sh
PEOPLE_MODEL_PATH=<path to seg-nano-fp16.onnx> pnpm client-dev
```

Open `http://localhost:3000/person-mask-check` and choose a photo, or add `?photo=<address>`. Add `?hosted` to use the files in the bucket instead.

To compare with the bench, run Seg Nano FP16 at cutoff 0.3 on the same photo. The bench's photo test page shrinks the picture its own way, which can change which unsure parts are marked. Its video pages shrink frames like the app does: given the same `VideoFrame`, the two masks were identical on `sample.jpg`.

## How the model is made

`browser-vision-bench`'s `scripts/setup.py` exports RF-DETR Seg Nano's released weights to ONNX with `rfdetr[onnx]==1.13.2`, then converts them with `onnxruntime.transformers.float16.convert_float_to_float16(..., keep_io_types=True)`, so the model still takes and returns 32-bit floats. The bench's README has the setup steps.

A new export may not be byte-identical, and the script then refuses it. Keep using the pinned file unless the model is meant to change.

## Changing a file

Files are cached for a year and never overwritten, so a changed file needs a new key.

- **Model:** update its `size` and `sha256`, and set `MODEL_VERSION` to the first 12 characters of the new hash.
- **ONNX Runtime:** `pnpm add -E onnxruntime-web@<version>`, then update `ORT_VERSION`, the sizes and hashes, and the version in `public/licenses/onnxruntime-web.txt`. The app's JavaScript and the hosted `.wasm` must be the same version.

A changed notice needs its new size and hash in the manifest too. If its folder is already uploaded, delete the old `LICENSE.txt` from the bucket first, since the script skips a key that exists. Tests fail when the runtime files or notices don't match it.

Then upload and verify again. Leave the old files in the bucket while a deployed version still uses them.

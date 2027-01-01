# People model files

People and Background regions (`docs/prd/people-regions.md`) need a people model (28 MB to download) and the ONNX Runtime files that run it. They are served from the public R2 bucket, not from the repo or Vercel.

`src/config/peopleModel.config.ts` lists every file with its key, size, SHA-256 and content type. The app and the upload script both read it.

| File | Comes from | License |
| --- | --- | --- |
| `seg-nano-fp16.pack8` | A `browser-vision-bench` checkout, `public/models/` | Apache 2.0, `public/licenses/rf-detr.txt` |
| `ort-wasm-simd-threaded.asyncify.wasm` and `.mjs` | The `onnxruntime-web` package, pinned to an exact version | MIT, `public/licenses/onnxruntime-web.txt` |

Each license notice is uploaded as `LICENSE.txt` beside the files it covers.

## Uploading

Needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` and `R2_PUBLIC_URL` in `.env`. The dry run needs none of them, and the verify mode only `R2_PUBLIC_URL`.

1. List what would be uploaded:

   ```sh
   pnpm upload-people-model <path to seg-nano-fp16.pack8> --dry-run
   ```

2. Upload. Files already in the bucket are skipped, so a second run uploads nothing:

   ```sh
   pnpm upload-people-model <path to seg-nano-fp16.pack8>
   ```

3. Check that the bucket's CORS rule (Cloudflare dashboard, R2, the bucket, Settings, CORS Policy) allows `GET` from `https://www.fractaleyez.com` and `http://localhost:3000`. `fractaleyez.com` redirects to `www`, so it needs no entry. A Vercel preview or another dev port needs its own.

4. Verify. This downloads every file once per origin, about 65 MB in total, and checks the status, CORS, content type, cache life, size, SHA-256 and that the Brotli files arrive as stored:

   ```sh
   pnpm upload-people-model --verify
   ```

If production uses another bucket, repeat steps 2 and 4 with `--env=production`, with that bucket's `R2_*` values in `.env.production`.

The script stops before uploading anything if a file's size or hash is not the pinned one.

## How the app loads them

`PeopleRegions` (`src/visualization/person-mask/`) starts the download as soon as a layer uses a region, from a region button or from a preset or shared link that uses one. `PeopleRegions.hold()` starts it before any layer uses a region: the loading screen on a preset link and a preset picked later both hold it, and show their look once it is ready. People are looked for in what the Video layer shows (`VideoLayer.getPeopleSource`), and the camera is opened only when that is the camera.

`ModelPreload` downloads the files ahead of time, in a worker of its own, once startup is over and the preset list is in. It never touches the GPU: asking for one holds up drawing for about 100 ms, so that waits until someone picks a region. It skips phones, data saver, mobile data and browsers without WebGPU. A GPU that cannot run the model still gets the download, once. A region picked while it runs waits for it instead of downloading twice.

The runtime's `.wasm` is stored with Brotli (`Content-Encoding: br`, 28.7 MB down to 4.2), which the browser unpacks. Sizes and hashes in the config are the unpacked file's.

`WorkerPersonMask` downloads whatever is still missing when it is started. The address comes from `R2_PUBLIC_URL` when the client is built, so Vercel builds need it set. Without it the mask fails with `no-address` and every region draws as Everywhere.

## Offline use

Once downloaded, the model and both runtime files stay in the browser's Cache Storage (`model-cache.ts`), in a cache named after their versions. A file is stored only when it is whole and its SHA-256 matches. Starting a new version's download deletes the old version's cache.

The browser asks the server for a worker's script each time the worker starts, so the app also holds the mask worker's code in memory (`worker-code.ts`). It fetches that shortly after startup, and only for viewers who have the model cached. From then on a region can be turned on with no network.

- Opening the app itself with no network does not work.
- After a release with a new model version, turn a region on once while online before a show with no network.
- The browser may clear the cache when the disk is nearly full. A private window loses it when it closes.

## The light model

A phone runs the large model at about 3 masks a second, so phones (`src/utils/isPhone.ts`) use MediaPipe's Selfie Segmentation (Apache 2.0, `public/licenses/mediapipe-selfie-segmentation.txt`) for the camera instead. It runs on the processor through ONNX Runtime's plain build, one thread, in its own worker (`light-mask.worker.ts`), so it needs no WebGPU and leaves the GPU to the visuals. On the shuffling clip, cropped to a phone's shape, its outline overlaps the large model's by 91% on a typical frame.

Everything else uses both (`ModelPicker`, `model-picker.ts`). The light one finds people from the first moment, and the large one starts behind it: once the light one is ready, so the two downloads don't share the connection, or at once when its files are kept here from an earlier visit. It takes over when it has an outline of a picture as new as the one on show. If it is first, the light one never shows. So a preset with a webcam region opens as soon as either model runs.

The light one stays, or comes back, when:

- the large one cannot run or fails, for example without WebGPU, or on a preview, which cannot load its files;
- it stays below 8 masks a second for 3 seconds (`PeopleRegions.judgeModel`). Auto quality waits for that before it lowers a tier;
- the quality is set to Saver by hand, for as long as it is.

The model in use goes on until the other has an outline. If the light one fails, the large one stays.

After the first two the large one is tried again (`PEOPLE_RETRY_*` in `quality.config.ts`):

- 15 seconds after the light one took over, counted only while there are pictures to look at. Picking a higher quality by hand tries it at once. Auto's own steps up do not, since the try could undo the step.
- One that was too slow runs out of sight first, beside the light one, which stays on screen. It takes over after 8 masks a second or more for 3 seconds, once it has warmed up. If it is still too slow it stops, and nothing on screen shows the try. The try counts as a load, so Auto does not take its hitches for a heavy scene.
- One that failed starts again and takes over with its first outline. Only a failure that can clear is tried (a download, a worker that hung), not a machine without WebGPU. A preview tries too, and fails each time.
- Each try that does not hold doubles the wait, up to 4 minutes. Once the large one has been in use for 30 seconds, the wait is 15 seconds again.

- Its two files are part of the build, not in the bucket: webpack puts them in `public/people-model/`, named by their contents. The download is about 4 MB. They work on previews, and browsers keep them for a year, since a changed file has a new name (`vercel.json`). They are downloaded ahead of time before the large model's (`light-preload.ts`), except on data saver, mobile data, and where the large model is kept already.
- It does not tell people apart: each patch of the mask counts as one person (`light-mask.ts`), so two who overlap are one until they part. Small patches are left out.
- `?people=light` and `?people=full` in the address keep to one model on any device, to compare them. Use `?people=full` for a show that has to run on RF-DETR.
- After updating `onnxruntime-web`, change `LIGHT_RUNTIME_BYTES` (`src/config/lightPeopleModel.config.ts`); a test fails until then.
- `scripts/convert-selfie-model.py` made `selfie-segmentation.onnx` from the `.tflite` file in the npm package `@mediapipe/selfie_segmentation` 0.1.1675465747.

## How fast it runs on a device

Add `?masks=1` to the address (`https://www.fractaleyez.com/?masks=1`) and turn a people region on with the camera. It writes the masks a second, the time the model takes for each, how far the picture is behind and the frame rate over the visual, new every 5 seconds. It is there for phones, which have no console. Read it again after a minute, since a warm phone slows down. The large model's files only load on the live site and on `localhost:3000`, not on a preview. The light one, loads anywhere.

## The built-in clips

`pnpm clip-outlines` runs the same model and decoding over every built-in clip and writes what it finds to `public/clip-outlines/`, so nobody's machine has to: a phone plays them at the clip's own frame rate, and nothing is downloaded but the outlines (311 KB for `shuffling.mp4`). It leaves out anyone who shows for a moment only, like a reflection. It runs on the CPU at about a second a frame, downloads the model from the production bucket (or reads `PEOPLE_MODEL_PATH`), and needs ffmpeg.

It also saves where the largest person is through the clip to `src/config/clipFocus.json`, smoothed, for the crop that follows them on a narrow screen.

Run it after a clip is added or replaced. Each file has the hash of its clip, and a test fails when they no longer match. If a file does not download, the app uses the model on that clip.

## Checking the mask on a photo

The dev server has a page that runs one photo through the worker and tints the people. It is not part of a build. It works before the upload, with the model from a `browser-vision-bench` checkout:

```sh
PEOPLE_MODEL_PATH=<path to seg-nano-fp16.pack8> pnpm client-dev
```

Open `http://localhost:3000/person-mask-check` and choose a photo, or add `?photo=<address>`. Add `?hosted` to use the files in the bucket instead.

To compare with the bench, run Seg Nano FP16 at cutoff 0.3 on the same photo. The bench's photo test page shrinks the picture its own way, which can change which unsure parts are marked. Its video pages shrink frames like the app does: given the same `VideoFrame`, the two masks were identical on `sample.jpg`.

## How the model is made

`browser-vision-bench`'s `scripts/setup.py` exports RF-DETR Seg Nano's released weights to ONNX with `rfdetr[onnx]==1.13.2`, then converts them with `onnxruntime.transformers.float16.convert_float_to_float16(..., keep_io_types=True)`, so the model still takes and returns 32-bit floats. The bench's README has the setup steps.

`python scripts/pack8.py public/models/seg-nano-fp16.onnx` in that checkout then packs it to `seg-nano-fp16.pack8`, with each weight in 8 bits. `pack8.ts` turns it back into the FP16 model once, when it is downloaded, and the browser keeps that. Its hash is pinned too, as `unpacked`: `--check` writes the unpacked file.

A new export may not be byte-identical, and the script then refuses it. Keep using the pinned file unless the model is meant to change.

## Changing a file

Files are cached for a year and never overwritten, so a changed file needs a new key.

- **Model:** update its `size`, `sha256` and `unpacked`, and set `MODEL_VERSION` to the first 12 characters of the new hash.
- **ONNX Runtime:** `pnpm add -E onnxruntime-web@<version>`, then update `ORT_VERSION`, the sizes and hashes, and the version in `public/licenses/onnxruntime-web.txt`. The app's JavaScript and the hosted `.wasm` must be the same version.

A changed notice needs its new size and hash in the manifest too. If its folder is already uploaded, delete the old `LICENSE.txt` from the bucket first, since the script skips a key that exists. Tests fail when the runtime files or notices don't match it.

Then upload and verify again. Leave the old files in the bucket while a deployed version still uses them.

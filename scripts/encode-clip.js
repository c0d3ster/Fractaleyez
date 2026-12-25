// Encodes a video for the Video layer: 1080p at most, no sound, and cheap to step through.
//
//   node scripts/encode-clip.js <source video> <public/name.mp4> [quality, 27 by default; lower is better and bigger]
//
// While a clip fades in it is paused and stepped forward with a seek per frame (VideoLayer.stepIncoming), and a seek decodes everything since
// the last keyframe. So the start of the clip, as much as the longest crossfade, gets a keyframe every few frames, and there are no B-frames.
// Needs ffmpeg on the PATH. Run `pnpm clip-thumbs` afterwards.
import { execFileSync } from 'node:child_process'

const [source, target, quality = '27'] = process.argv.slice(2)
if (!source || !target?.endsWith('.mp4')) {
  console.error('Usage: node scripts/encode-clip.js <source video> <public/name.mp4> [quality]')
  process.exit(1)
}

// A keyframe every 0.25 s for 2 s, then every 0.5 s up to the longest crossfade (5 s).
const KEYFRAMES = 'expr:if(lt(t,2),gte(t,n_forced*0.25),if(lt(t,5),gte(t,2+(n_forced-8)*0.5),0))'

execFileSync('ffmpeg', [
  '-v', 'error', '-y', '-i', source, '-an',
  '-vf', 'scale=\'min(1920,iw)\':\'min(1080,ih)\':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos',
  '-c:v', 'libx264', '-preset', 'slower', '-crf', quality, '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-bf', '0', '-x264-params', 'keyint=90:min-keyint=1:scenecut=0', '-force_key_frames', KEYFRAMES,
  '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
  '-movflags', '+faststart', target,
], { stdio: 'inherit' })

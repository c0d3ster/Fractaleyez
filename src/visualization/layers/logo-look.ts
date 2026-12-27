import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { FULL_BOUNDS, loadImageShape, type Bounds } from '../../utils/opaqueBounds'
import { getResolvedSpriteUrl } from '../../utils/spriteCache'
import { acquireSpriteTexture, releaseSpriteTexture } from '../../utils/textureCache'
import type { LogoConfigSection, UserConfigSection } from '../../config/configDefaults'
import type { LayerSections } from '../../config/layerSections'
import { logoConfig } from '../../config/logo.config'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { userConfig } from '../../config/user.config'
import { logoHeading, wrapAngle } from '../../config/heading'
import { HeadingFollower } from '../../config/headingFollower'
import { logoBoxCorners, type ScreenPoint } from '../../input/logoDragGeometry'
import { CameraManager } from '../camera-manager'
import { compileScene } from './compile-scene'
import { getMusicSpeedMultiplier } from '../music-speed'
import { createBicubicUniforms, enableBicubicMap } from './bicubic-map'
import { LogoSolid } from './logo-solid'
import { shiftProjection } from './logo-projection'
import { blendPlace, eyePlace, EyeTurn, type LogoPlace, type ThirdEye } from './third-eye'
import { copyMatrix, followTwist, rigidTurn, twistForSpin } from './logo-spiral'
import { BLOOM_CAPACITY, LogoBloomMesh } from './logo-bloom-mesh'
import {
  BLOOM_STRIDE,
  CYCLE_START,
  CYCLE_STEP_MS,
  ROUND_EDGE,
  bloomDepth,
  bloomKnobs,
  cycleBeat,
  cycleGenerations,
  follow,
  followPeak,
  followReactive,
  getBloomShape,
  hitStrength,
  layoutBloom,
  reactiveTarget,
  type BloomKnobs,
  type CycleState,
  type BloomShape,
  type Edge,
} from './logo-bloom'
import { edgeFromHull, traceHull } from './logo-hull'
import { QUALITY_PROFILES } from '../../config/quality.config'
import { computeSides, computeSidesOffThread, type LogoSides } from './logo-sides'
import { type WallMesh } from './logo-walls'

// Local distance in front of the camera. The logo fills `logoConfig.baseHeightFraction` of the viewport height at Size 1.
const LOGO_DISTANCE = 10
const SHAKE_VIEWPORT_FRACTION = 0.05

// Thickness: the image's front and back faces sit `DEPTH_FRACTION` of the logo's height apart, blended so the image keeps its soft
// edges, and joined by walls traced from the image's alpha at `SIDE_ALPHA_CUTOFF` (logo-walls.ts), each wall in the color of the
// edge it stands on. Just inside each face is a cap: the shape cut out at the same cutoff and drawn solid with depth, from a copy of
// the image with every solid pixel recolored to the nearest edge (edge-fill.ts). Caps and walls close the solid, so where a face is
// faded out (below) or see-through, a turned logo shows a solid in its edge colors instead of its hollow inside and the far face.
// The plain logo and every zoom copy are each one such solid (logo-solid.ts).
const DEPTH_FRACTION = 0.1
const SIDE_ALPHA_CUTOFF = 0.5
// How far each cap sits inside its face, as a fraction of the thickness, so a face never fights its own cap for depth.
const CAP_INSET = 1 / 63
// The walls are traced from, and the caps cut from, a copy of the image at most this many pixels across: the trace and the edge fill
// each run once over every pixel when the logo loads.
const SIDE_TEXTURE_MAX_PX = 512

// Seen nearly edge-on, a face is a sliver so thin that each pixel spans most of the texture, and the GPU falls back to
// the smallest mipmap: the average of the whole image, which is dim and part transparent. That drew a faint line
// across the full image height, transparent margins included. So the faces fade out as the logo turns edge-on: fully
// visible while |cos(spin)| is above `FACE_FADE_START`, gone below `FACE_FADE_END`. The caps and walls carry the shape.
const FACE_FADE_START = 0.3
const FACE_FADE_END = 0.05

// How the lean at the edge of the swing grows with Sway: (Sway / max Sway) to this power. 1 is linear (Sway 100 leans a
// fifth as far as 500); lower lifts the small Sways, so at 0.5 Sway 100 leans about 45% as far and Sway 20 about 20%.
const SWAY_LEAN_EXPONENT = 0.5

// Endless zoom: flying into a point of the image. The logo is drawn as a chain of flat copies, each `ZOOM_RATIO` times
// smaller than the one before and placed so the focus point of every copy lands on the focus point of the one it sits
// in (a Droste). Zooming scales the whole chain up around the focus. A copy fades out around the logo's own size (what
// Size sets, the same as with Zoom off): it is fully opaque until `ZOOM_FADE_START` levels (the logo's own size) and
// is gone at `ZOOM_FADE_END` levels. By the time it is a whole level (`ZOOM_RATIO` times) bigger,
// the next copy inside it has grown to the logo's own size and the chain starts over, which is invisible because it
// looks the same one level in. The copies inside are only faded in while they are still too small to see, so nothing
// pops. Copy `j` sits `phase - j` levels from full size.
// While Zoom is on, Spin twists the chain into a spiral (logo-spiral.ts): each copy is turned about the focus by its level times the
// twist, so the copies' matrices are set by hand (the logo group's aspect scale would shear a plain rotation).
// Where the zoom dives in, as 0..1 across the image (y down); the pad sets it.
type FocusPoint = { x: number, y: number }
// How fast the zoom runs: doublings of the image's size per second at User Speed 1, whatever the ratio.
const ZOOM_DOUBLINGS_PER_SPEED = 0.2
const ZOOM_RATIO = 16
const ZOOM_FADE_START = 0 // levels from the logo's own size where a copy starts to fade out (a level is a growth of ZOOM_RATIO)
const ZOOM_FADE_END = 0.5 // levels where it is gone; a copy is fully opaque at the logo's own size
const ZOOM_COPIES = 4 // the levels from full size down to a speck, with the fade-in just past it
const ZOOM_FADE_IN_START = -3 // levels below the logo's own size where the next copy starts to fade in; down here it is a speck
const ZOOM_FADE_IN_END = -2
const ZOOM_FIRST_COPY = 0 // the biggest copy is the one at full size, since the one above it would already be gone

// The on-screen outline (for dragging the logo) is only given while the logo was drawn this recently: a layer switched off keeps its
// last matrices but is no longer on screen.
const OUTLINE_STALE_MS = 1000
// Faces of the box the outline is taken from, in the unit space: both faces in 3D (a turned logo shows its thickness), the near one flat.
const OUTLINE_DEPTHS_3D = [-0.5, 0.5]
const OUTLINE_DEPTHS_FLAT = [0.5]

const clamp = (value: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, value))

const moveToward = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step)

const wrap01 = (value: number): number => value - Math.floor(value)

// What a canvas can draw the loaded logo image from.
const isDrawable = (image: unknown): image is HTMLImageElement | HTMLCanvasElement | ImageBitmap =>
  (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement)
  || (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement)
  || (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)

type ReadBack = { context: CanvasRenderingContext2D; pixels: ImageData }

/**
 * The image drawn on a canvas at most `SIDE_TEXTURE_MAX_PX` across, and its pixels. Null when the image cannot be read back (a
 * cross-origin image taints the canvas).
 */
const readBack = (image: HTMLImageElement | HTMLCanvasElement | ImageBitmap, width: number, height: number): ReadBack | null => {
  const scale = Math.min(1, SIDE_TEXTURE_MAX_PX / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { context, pixels: context.getImageData(0, 0, canvas.width, canvas.height) }
  } catch {
    return null
  }
}

/** The traced walls as one geometry: positions, vertex colors and triangles in the logo group's unit space. */
const toGeometry = ({ positions, colors, indices }: WallMesh): THREE.BufferGeometry => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  return geometry
}

/** An empty wall geometry with the traced one's attributes: three keys a program on which attributes exist, so an early compile matches the draw. */
const emptyWalls = (): THREE.BufferGeometry => toGeometry({ positions: new Float32Array(0), colors: new Float32Array(0), indices: new Uint32Array(0) })

const hasSize = (image: unknown): image is { width: number; height: number } =>
  typeof image === 'object' && image !== null && 'width' in image && 'height' in image
  && typeof image.width === 'number' && typeof image.height === 'number' && image.width > 0 && image.height > 0

/**
 * What is traced from an image: the walls, the caps' own copy of it and the outline the edge shapes grow from. Two looks of one image
 * share it through a crossfade, so it is freed with its last user.
 */
type LogoCut = {
  walls: THREE.BufferGeometry
  hasWalls: boolean
  // The image without mipmaps. Seen nearly edge-on, a mipmapped lookup averages the whole image
  // down to a partly transparent blur, which falls under `SIDE_ALPHA_CUTOFF` and cuts the middle of the sliver out.
  // Without mipmaps each pixel samples real texels, so the caps keep their coverage (a little aliasing, briefly).
  caps: THREE.Texture | null
  edge: Edge
  users: number
}

const emptyCut = (): LogoCut => ({ walls: emptyWalls(), hasWalls: false, caps: null, edge: ROUND_EDGE, users: 1 })

const releaseCut = (cut: LogoCut): void => {
  cut.users -= 1
  if (cut.users > 0) return
  cut.walls.dispose()
  cut.caps?.dispose()
}

/**
 * One look of the logo, which the Logo layer draws and crossfades (logo-layer.ts): two textured faces joined by traced walls, parented to its own camera, so it ignores `sway` panning (the
 * camera is never steered) and `scaleFactor`. Reacts to the shared beat: scale pulse, shake, glow (the Effects glow
 * switch), and a spin (speed 0 is still) that turns the whole logo around its vertical axis.
 */
export class LogoLook {
  private readonly scene = new THREE.Scene()
  private readonly cameraManager = new CameraManager()
  // Planes, not a Sprite (which always faces the camera), so the logo can turn on its vertical axis. Both faces draw,
  // so the back shows the image mirrored. The group's scale sets the logo size and, on z, the thickness.
  private readonly geometry = new THREE.PlaneGeometry(1, 1)
  // What is traced from the image; every solid shares its walls.
  private cut = emptyCut()
  // The lean toward the camera position turns this pivot, and the spin turns `logo` inside it, so the two compose
  // (the spin stays about the logo's own axis, whichever way it leans).
  private readonly pivot = new THREE.Group()
  private readonly logo = new THREE.Group()
  private readonly faceNormal = new THREE.Vector3()
  private readonly plain = new LogoSolid(this.geometry, this.cut.walls, { capInset: CAP_INSET, alphaCutoff: SIDE_ALPHA_CUTOFF })
  // The chain of copies for the endless zoom, biggest first.
  private readonly zoomCopies: LogoSolid[] = Array.from({ length: ZOOM_COPIES }, (): LogoSolid =>
    new LogoSolid(this.geometry, this.cut.walls, { capInset: CAP_INSET, alphaCutoff: SIDE_ALPHA_CUTOFF }))
  // In drawing order, each in its own pass: the plain logo, then the chain biggest first, so each copy draws over the one it sits in.
  private readonly solids: LogoSolid[] = [this.plain, ...this.zoomCopies]
  // The Bloom type: the logo as an IFS, instanced quads on the logo's own texture (logo-bloom.ts).
  private readonly bloom = new LogoBloomMesh(this.geometry)
  private readonly bloomLayout = new Float32Array(BLOOM_CAPACITY * BLOOM_STRIDE)
  // The most copies the Quality tier allows (setBloomCap).
  private bloomCap = QUALITY_PROFILES.quality.logoBloomCopies
  // The shape on screen and the knobs it was shown with. Picking another shape pulls this one back into the logo (bloomFill to 0, with the
  // knobs it had, though the picker has already set the new shape's), then grows the new one out.
  private bloomShown: BloomShape | null = null
  private bloomShownKnobs: BloomKnobs | null = null
  private bloomFill = 0
  // Reactive's level, 0 (the logo alone) to 1 (the whole bloom): the last beat's strength, falling with the beat.
  private bloomLevel = 0
  private energyPeak = 0
  private hitStrength = 0
  // Cycle: its place, and the generations shown, easing toward its step. Picking a shape starts it over.
  private cycle: CycleState = CYCLE_START
  private cyclePicked: BloomShape | null = null
  private cycleGrown = 0
  // The bloom's turn in the screen plane, about the logo's middle (radians clockwise): the logo's heading.
  private bloomRoll = 0
  private zoomPhase = 0
  // How much of the zoom chain and of the bloom shows, each following the Type over the Crossfade Duration so changing it fades. The plain
  // logo shows the rest.
  private zoomMix = 0
  private bloomMix = 0
  // The first frame with an image takes the Type as it is, so a logo that loads zoomed does not start plain and fade.
  private typeMixPlaced = false
  /**
   * How far the logo has turned (radians clockwise): the spin in the screen plane when flat, around the vertical axis in 3D. It always
   * moves at the Spin rate and is what the Spin dial shows, including while zooming, where the chain turns at that rate too.
   */
  private bearing = logoHeading.angle
  // Radians each zoom copy is turned past the one around it (logo-spiral.ts), easing toward what Spin asks for.
  private twist = 0
  // The zoom chain's rigid turn in the screen plane, about the focus point (radians clockwise): the part of the spin the twist does not
  // cover. It starts at the plain logo's own turn when the chain fades in, so the two line up.
  private zoomRoll = 0
  // In 3D, the vertical-axis turn the logo had when Zoom came on; the logo eases from it to face-on as the chain fades in.
  private heldTilt = 0
  // In 3D, while Zoom fades out: the vertical-axis turn the logo eases back into, kept unwrapped so passing half a turn does not jump
  // (the bearing wraps at +-pi, and scaling a wrapped angle would flip the logo).
  private releaseTilt = 0
  private wasZooming = false
  // Whether a flat type (Zoom or Bloom) was showing or picked last frame: in 3D the logo eases face-on while one is in.
  private wasFlat = false
  private wasFlatOn = false
  private readonly headingFollower = new HeadingFollower(logoHeading)
  // The preset loads taken so far (Heading.placements). 0 so a preset that loaded before this look existed still sets the zoom chain's turn.
  private placementsSeen = 0
  // Every material the glow brightens.
  private readonly glowing: THREE.MeshBasicMaterial[] = [...this.solids.flatMap((solid) => solid.tinted), this.bloom.material]
  private spriteUrl = ''
  private texture: THREE.Texture | null = null
  // The image whose sides are traced or being traced (startSides), so each is traced once.
  private sidesFor: THREE.Texture | null = null
  // Ultra samples the faces and the zoom copies bicubically where the image is drawn larger than its own size.
  private readonly bicubic = createBicubicUniforms()
  // The visible part of the image (its opaque bounds, as the Logo Pad draws it), for the on-screen outline; the whole frame until read.
  private visibleBounds: Bounds = FULL_BOUNDS
  // When the logo was last drawn (performance.now), so the outline is not given for a layer no longer drawn.
  private drawnAt = -Infinity
  private readonly outlineMatrix = new THREE.Matrix4()
  private readonly outlineCorner = new THREE.Vector3()
  private readonly bufferSize = new THREE.Vector2()
  // The Third eye: the head the logo sits on and how far it is there, or null at its stored place (setThirdEye).
  private eye: ThirdEye | null = null
  private drawnCenter: ScreenPoint | null = null
  // The zoom chain's rigid turn as drawn: zoomRoll, less what the Third eye holds still.
  private shownZoomRoll = 0
  // The logo's turns as the Third eye scales them: in the screen plane, the zoom chain's, and the one around the vertical axis in 3D.
  private readonly bearingTurn = new EyeTurn()
  private readonly zoomTurn = new EyeTurn()
  private readonly tiltTurn = new EyeTurn()

  // How much of the look shows, for the crossfade from one to the next.
  private opacity = 1

  /**
   * `traceInline` says whether a new image's sides may be traced on the main thread (true while no layer is on screen yet). `previous` is
   * the look this one replaces: the music's level carries on from it, and so does what is traced when the image is the same.
   */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private sections: LayerSections<'logo'>,
    private readonly traceInline: () => boolean = () => false,
    previous?: LogoLook,
  ) {
    this.solids.flatMap((solid) => solid.faces).forEach((material) => enableBicubicMap(material, this.bicubic))
    this.cameraManager.init()
    const camera = this.cameraManager.getCamera()
    this.solids.forEach((solid) => {
      this.logo.add(solid.group)
      solid.group.matrixAutoUpdate = false
    })
    this.logo.add(this.bloom.mesh)
    this.pivot.add(this.logo)
    camera.add(this.pivot)
    this.pivot.position.z = -LOGO_DISTANCE
    this.scene.add(camera)
    this.logo.visible = false
    // The image starts loading now rather than on the first draw, so the logo can be the first thing on screen.
    this.syncSprite()
    if (previous) this.takeOver(previous)
  }

  private takeOver = (previous: LogoLook): void => {
    this.energyPeak = previous.energyPeak
    this.hitStrength = previous.hitStrength
    this.bloomLevel = previous.bloomLevel
    if (!this.texture || this.texture !== previous.texture || !previous.cut.caps) return
    this.visibleBounds = previous.visibleBounds
    this.sidesFor = this.texture
    previous.cut.users += 1
    this.setCut(previous.cut)
  }

  /** How far the logo has turned, in radians clockwise. */
  getBearing = (): number => this.bearing

  /** Keeps the look on the settings given from here on: it is fading out, and the live config is already the next look's. */
  freeze = (settings: { logo: LogoConfigSection; user: UserConfigSection }): void => {
    this.sections = { ...settings, isLeaving: true }
  }

  /** Ready once the image has loaded and its sides are traced (in a worker, started here), or when there is none to show. */
  isReady = (): boolean => {
    if (this.spriteUrl === '') return true
    if (this.texture && hasSize(this.texture.image)) this.startSides(this.texture)
    return this.cut.caps !== null
  }

  // As soon as the image's texture exists, before it has loaded or been traced: the caps meanwhile hold the image itself (applyMaps), so they
  // compile with the program their own copy draws with.
  canCompile = (): boolean => this.spriteUrl === '' || this.texture !== null

  compile = (): Promise<void> => compileScene(this.renderer, this.scene, this.cameraManager.getCamera())

  /** Moves the look on by a frame and draws it at `opacity` over what is in the current render target. */
  draw = (deltaTime: number, audio: AudioSnapshot, opacity: number): void => {
    this.opacity = opacity
    this.syncSprite()
    if (this.texture) this.animate(deltaTime, audio)
    if (this.logo.visible) this.drawnAt = performance.now()
    const camera = this.cameraManager.getCamera()
    // One pass per shown solid, with only that solid visible and the depth cleared first, so solids never hide each other.
    const { autoClear } = this.renderer
    this.renderer.autoClear = false
    const bloomShown = this.bloom.isShown
    this.bloom.mesh.visible = false
    this.solids.filter((solid) => solid.isShown).forEach((shown) => {
      this.solids.forEach((solid) => { solid.group.visible = solid === shown })
      this.renderer.clearDepth()
      this.renderer.render(this.scene, camera)
    })
    // The bloom last, over the plain logo or the zoom chain it fades in from.
    if (bloomShown) {
      this.solids.forEach((solid) => { solid.group.visible = false })
      this.bloom.mesh.visible = true
      this.renderer.render(this.scene, camera)
    }
    this.renderer.autoClear = autoClear
  }

  /** Takes the Type and its settings as they are now, like the first frame does, so the logo does not come in as its old Type and fade over. */
  settle = (): void => {
    const { type, spinSpeed } = this.sections.logo
    this.typeMixPlaced = false
    this.wasZooming = false
    this.wasFlat = false
    this.wasFlatOn = false
    this.twist = type.value === 'zoom' ? twistForSpin(spinSpeed.value) : 0
    this.bloomShown = getBloomShape(type.value) ?? null
    this.bloomFill = 1
  }

  /** How much the faces and zoom copies are sampled bicubically where they are drawn larger than the image itself: 0 is the GPU's bilinear filter, 1 is fully bicubic, in between mixes the two. */
  setSmoothMagnification = (amount: number): void => {
    this.bicubic.uBicubic.value = amount
  }

  /**
   * The Third eye (third-eye.ts): the logo is drawn that far from its stored position and size toward the forehead of `head`, tilted with
   * it, and its Spin stands still and eases upright meanwhile. Null draws it as stored. Nothing here writes the config.
   */
  setThirdEye = (eye: ThirdEye | null): void => {
    this.eye = eye
  }

  /** Where the middle of the logo was last drawn, as positionX and positionY count: its stored position, or off it with the Third eye. */
  getScreenCenter = (): ScreenPoint | null => this.drawnCenter

  /** The most copies the Bloom draws, from the Quality tier. */
  setBloomCap = (copies: number): void => {
    this.bloomCap = Math.min(BLOOM_CAPACITY, copies)
  }

  resize = (): void => {
    this.cameraManager.onResize()
  }

  /**
   * The logo's outline on screen as of the last frame drawn, for dragging it on the visual: the corners of the box around its
   * visible part (through its thickness in 3D), put through the same matrices it was drawn with (size and beat swell, shake, spin,
   * 3D turn, lean, position), as 0..1 fractions of the view (y down). Their convex hull is exactly the box as drawn; the image's
   * see-through parts inside the box count as the logo, as on the pad. With Zoom mostly in, the box is the logo's own size where the
   * chain passes through it (turned about the focus with the chain), not the bigger copies fading out around it. With Bloom mostly in, it
   * is the root of the bloom (turned with it), not the copies around it. Null when the logo
   * is not drawn (no image yet, or not drawn lately).
   */
  getScreenOutline = (): ScreenPoint[] | null => {
    const image: unknown = this.texture?.image
    if (!this.logo.visible || !hasSize(image) || performance.now() - this.drawnAt > OUTLINE_STALE_MS) return null
    const { logo } = this.sections
    const aspect = image.width / image.height
    const zoomed = this.zoomMix >= 0.5
    const bloomed = this.bloomMix >= 0.5
    if (bloomed) {
      this.outlineMatrix.fromArray(copyMatrix(1, this.bloomRoll, aspect, 0, 0))
    } else if (zoomed) {
      this.outlineMatrix.fromArray(copyMatrix(1, this.shownZoomRoll, aspect, logo.focusX.value - 0.5, 0.5 - logo.focusY.value))
    } else {
      this.outlineMatrix.copy(this.plain.group.matrix)
    }
    this.outlineMatrix.premultiply(this.logo.matrixWorld)
    const camera = this.cameraManager.getCamera()
    const depths = logo.threeD.value && !zoomed && !bloomed ? OUTLINE_DEPTHS_3D : OUTLINE_DEPTHS_FLAT
    return logoBoxCorners(this.visibleBounds, depths).map(([x, y, z]) => {
      this.outlineCorner.set(x, y, z).applyMatrix4(this.outlineMatrix).project(camera)
      return { x: (this.outlineCorner.x + 1) / 2, y: (1 - this.outlineCorner.y) / 2 }
    })
  }

  dispose = (): void => {
    this.releaseTexture()
    this.solids.forEach((solid) => solid.dispose())
    this.bloom.dispose()
    releaseCut(this.cut)
    this.geometry.dispose()
  }

  /** Follows `logo.sprite`; an empty value just hides the logo. */
  private syncSprite = (): void => {
    const [url = ''] = this.sections.logo.sprite.value
    if (url === this.spriteUrl) return
    this.releaseTexture()
    this.spriteUrl = url
    this.visibleBounds = FULL_BOUNDS
    if (!url) return
    const resolved = getResolvedSpriteUrl(url)
    this.texture = acquireSpriteTexture(resolved)
    // Read once per image and shared with the Logo Pad, which draws the same box.
    void loadImageShape(resolved).then(({ bounds }) => { if (this.spriteUrl === url) this.visibleBounds = bounds })
    this.applyMaps()
  }

  private releaseTexture = (): void => {
    this.sidesFor = null
    if (this.texture) releaseSpriteTexture(this.texture)
    this.texture = null
    this.setCut(emptyCut())
    this.logo.visible = false
  }

  // Until the caps have their own copy (startSides) they hold the image, so their program is the textured one from the start; nothing
  // shows it, since the logo stays hidden until the copy is in.
  private applyMaps = (): void => {
    this.solids.forEach((solid) => solid.setMaps(this.texture, this.cut.caps ?? this.texture))
    this.bloom.setMap(this.texture)
  }

  /** Swaps in what is traced from an image, or nothing (emptyCut). */
  private setCut = (cut: LogoCut): void => {
    releaseCut(this.cut)
    this.cut = cut
    this.solids.forEach((solid) => solid.setWalls(cut.walls))
    this.applyMaps()
  }

  /**
   * Lays out the chain of copies at the current zoom phase; the unit plane spans [-0.5, 0.5], so the focus is an offset from the middle.
   * The copies are flat (no extrusion) while zooming: the plain thick logo crossfades to them. A thick chain was tried and parked on the
   * branch `experiment/logo-3d-zoom`, since its origin could not match 3D off without a visible hop while the logo spins (see the 3D
   * logo zoom note in docs/implementation-plans/visualizer-layers.md).
   */
  private updateZoom = (focus: FocusPoint, aspect: number, roll: number, opacity: number, faceOpacity: number): void => {
    const px = focus.x - 0.5
    const py = 0.5 - focus.y // image y runs down, the plane's runs up
    this.zoomCopies.forEach((copy, i) => {
      const level = this.zoomPhase - (i + ZOOM_FIRST_COPY)
      const scale = Math.pow(ZOOM_RATIO, level)
      copy.group.matrix.fromArray(copyMatrix(scale, roll + level * this.twist, aspect, px, py))
      copy.group.matrixWorldNeedsUpdate = true
      const fadeOut = 1 - THREE.MathUtils.smoothstep(level, ZOOM_FADE_START, ZOOM_FADE_END)
      const fadeIn = THREE.MathUtils.smoothstep(level, ZOOM_FADE_IN_START, ZOOM_FADE_IN_END)
      copy.update({ is3D: false, hasWalls: this.cut.hasWalls, opacity: fadeOut * fadeIn * opacity, faceOpacity })
    })
  }

  /**
   * Lays out and places the bloom. By default it springs out on each detected beat by the hit's strength against the recent peak, all of
   * it only on the biggest hits, and settles with the beat (hitStrength, reactiveTarget); with no beat it is the logo alone. With Cycle, it grows out to fully grown and
   * back in, a step a beat (cycleBeat). Picking another shape pulls the one on screen back into the logo, then grows the new
   * one out.
   */
  private updateBloom = (aspect: number, rootPx: number, steadyPx: number, deltaTime: number, audio: AudioSnapshot): void => {
    const { logo } = this.sections
    const picked = getBloomShape(logo.type.value) ?? null
    const live = bloomKnobs(logo.bloomCopies.value, logo.bloomShrink.value, logo.bloomReach.value, logo.bloomTwist.value)
    const reactive = !logo.bloomCycle.value
    this.energyPeak = followPeak(this.energyPeak, audio.energy, audio.energyAverage, deltaTime)
    if (picked !== this.cyclePicked) {
      this.cyclePicked = picked
      this.cycle = CYCLE_START
    }
    const target = picked
    if (audio.beat.fresh) this.hitStrength = hitStrength(audio.energy, audio.energyAverage, this.energyPeak)
    this.bloomLevel = reactive ? followReactive(this.bloomLevel, reactiveTarget(this.hitStrength, audio.beat.value), deltaTime) : 0

    const crossfadeMs = getParticleCrossfadeDurationMs()
    const step = crossfadeMs > 0 ? deltaTime / (crossfadeMs / 2) : Infinity
    if (this.bloomMix <= 0) {
      // Out of sight: the next bloom starts grown, in whatever shape is picked.
      this.bloomShown = target
      this.bloomFill = 1
    } else if (target && target !== this.bloomShown) {
      this.bloomFill = moveToward(this.bloomFill, 0, step)
      if (this.bloomFill <= 0) this.bloomShown = target
    } else {
      this.bloomFill = moveToward(this.bloomFill, 1, step)
    }
    if (this.bloomShown === picked) this.bloomShownKnobs = live
    const shape = this.bloomShown
    if (this.bloomMix <= 0 || !shape) {
      this.bloom.update(this.bloomLayout, 0, aspect, 0, 0)
      return
    }
    // The picked shape uses the knobs as set; one pulling back after another was picked keeps the knobs it had.
    const knobs = shape === picked ? live : this.bloomShownKnobs ?? live
    const { generations, drawPx } = bloomDepth(shape, knobs, this.cut.edge, rootPx, steadyPx, this.bloomCap)
    let grown: number
    if (reactive) {
      grown = generations * this.bloomFill * this.bloomLevel
    } else {
      if (audio.beat.fresh && shape === target) this.cycle = cycleBeat(this.cycle, generations)
      this.cycleGrown = follow(this.cycleGrown, cycleGenerations(this.cycle.step, generations), deltaTime, CYCLE_STEP_MS, CYCLE_STEP_MS)
      grown = this.cycleGrown * this.bloomFill
    }
    const count = layoutBloom(shape, knobs, this.cut.edge, generations, grown, drawPx, this.bloomLayout)
    this.bloom.update(this.bloomLayout, count, aspect, this.bloomRoll, this.bloomMix * this.opacity)
  }

  /**
   * Once per loaded image: traces the walls from its pixels and gives the caps their copy of it, without mipmaps and with its inside
   * recolored to the nearest edge; the original (shared, mipmapped) stays on the faces. The tracing runs in a worker (computeSidesOffThread),
   * and the logo stays hidden until it is back. When the image cannot be read back (a cross-origin image) there are no walls, and the caps
   * get a plain copy at once.
   */
  private startSides = (source: THREE.Texture): void => {
    if (this.sidesFor === source) return
    this.sidesFor = source
    const image: unknown = source.image
    const read = isDrawable(image) && hasSize(image) ? readBack(image, image.width, image.height) : null
    if (!read) {
      this.setCut({ ...emptyCut(), caps: this.createCaps(source, null) })
      return
    }
    const { context, pixels } = read
    // The outline the Bloom's edge shapes grow from, before the edge fill recolors the pixels.
    const edge = edgeFromHull(traceHull(pixels.data, pixels.width, pixels.height, SIDE_ALPHA_CUTOFF * 255))
    const apply = ({ walls, filled }: LogoSides): void => {
      // A different image was picked meanwhile.
      if (this.sidesFor !== source) return
      pixels.data.set(filled)
      context.putImageData(pixels, 0, 0)
      this.setCut({ walls: toGeometry(walls), hasWalls: walls.indices.length > 0, caps: this.createCaps(source, context.canvas), edge, users: 1 })
    }
    const cutoff = SIDE_ALPHA_CUTOFF * 255
    // While nothing is on screen yet the frame it takes shows nothing, and the worker, competing with the rest of startup for the CPU,
    // took two to three times as long; later (a newly picked logo) it must not freeze the visuals.
    if (this.traceInline()) apply(computeSides(pixels.data, pixels.width, pixels.height, cutoff))
    else void computeSidesOffThread(pixels.data, pixels.width, pixels.height, cutoff).then(apply)
  }

  private createCaps = (source: THREE.Texture, canvas: HTMLCanvasElement | null): THREE.Texture => {
    const texture = canvas ? new THREE.CanvasTexture(canvas) : source.clone()
    if (canvas) {
      texture.colorSpace = source.colorSpace
      texture.flipY = source.flipY
    }
    texture.generateMipmaps = false
    texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    return texture
  }

  private animate = (deltaTime: number, audio: AudioSnapshot): void => {
    const { beat } = audio
    const { logo } = this.sections
    const image: unknown = this.texture?.image
    if (!this.texture || !hasSize(image)) return // still loading
    this.bicubic.uMapSize.value.set(image.width, image.height)
    // Hidden until the sides are traced (see startSides).
    if (!this.cut.caps) {
      this.startSides(this.texture)
      return
    }
    const camera = this.cameraManager.getCamera()
    const viewHeight = 2 * LOGO_DISTANCE * Math.tan((camera.fov / 2) * (Math.PI / 180))
    // The beat only swells the logo while the Effects Wob Wob switch is on, like the particles' recoil.
    const swell = window.config.effects.wobWob.value ? beat.value * logoConfig.beatScale : 0
    const aspect = image.width / image.height
    // The Third eye draws the logo between its stored place and the forehead. With it away every value below is the stored one, untouched.
    const { eye } = this
    const place: LogoPlace | null = eye && blendPlace(
      { x: logo.positionX.value, y: logo.positionY.value, height: logoConfig.baseHeightFraction * logo.size.value, tilt: 0 },
      eyePlace(eye, aspect, this.visibleBounds),
      eye.amount,
      eye.placeAmount,
    )
    this.drawnCenter = { x: place?.x ?? logo.positionX.value, y: place?.y ?? logo.positionY.value }
    const logoSize = place ? place.height / logoConfig.baseHeightFraction : logo.size.value
    // How much of the logo's own turn shows: all of it, less what the Third eye holds upright.
    const own = eye ? 1 - eye.amount : null
    const size = viewHeight * logoConfig.baseHeightFraction * logoSize * (1 + swell)
    this.logo.scale.set(size * aspect, size, size * DEPTH_FRACTION)
    this.logo.visible = true

    // The pad's spot on the screen, 0..1 across the view with y down. The logo stays straight ahead of the camera and the
    // projection is shifted to put it there, so it is seen head-on wherever it sits: moved to a corner, a face-on logo
    // still shows no walls (it would look turned) and its face fade below reads the angle it is really seen at.
    shiftProjection(camera, ((place?.x ?? logo.positionX.value) - 0.5) * 2, (0.5 - (place?.y ?? logo.positionY.value)) * 2)

    const shake = beat.value * logo.shake.value * viewHeight * SHAKE_VIEWPORT_FRACTION
    this.logo.position.x = shake ? (Math.random() - 0.5) * 2 * shake : 0
    this.logo.position.y = shake ? (Math.random() - 0.5) * 2 * shake : 0

    // Speed 0 is still, negative turns the other way, and the music speeds it up by the same multiplier Orbit uses.
    // On a head the Spin stands still, so the head's tilt shows; it carries on from where it stopped once the logo is back.
    const spinSpeed = eye ? 0 : logo.spinSpeed.value
    const spin = spinSpeed * getMusicSpeedMultiplier(audio) * (deltaTime / 1000)
    const is3D = logo.threeD.value
    // Flat: only the near face draws and the image rolls in the screen plane (positive is clockwise, like Rotation).
    // 3D: turns around the vertical axis through the logo's center, like a planet on its axis.
    // Zoom swaps the plain logo for the chain of copies, each as thick as the plain logo at its size (they spin and lean
    // with the rest), crossfading over the Crossfade Duration. The chain starts at the logo's own size, so it takes over
    // from the plain logo without a jump.
    // Bloom takes over from the plain logo the same way, flat as well.
    const crossfadeMs = getParticleCrossfadeDurationMs()
    const type = logo.type.value
    const zoomOn = type === 'zoom'
    const bloomOn = getBloomShape(type) !== undefined
    const flatOn = zoomOn || bloomOn
    const zoomTarget = zoomOn ? 1 : 0
    const bloomTarget = bloomOn ? 1 : 0
    if (!this.typeMixPlaced) {
      this.zoomMix = zoomTarget
      this.bloomMix = bloomTarget
      this.typeMixPlaced = true
    }
    this.zoomMix = crossfadeMs > 0 ? moveToward(this.zoomMix, zoomTarget, deltaTime / crossfadeMs) : zoomTarget
    this.bloomMix = crossfadeMs > 0 ? moveToward(this.bloomMix, bloomTarget, deltaTime / crossfadeMs) : bloomTarget
    // How much of a flat type shows: the plain logo shows the rest. Going from Zoom to Bloom, one fades out as the other fades in.
    const flatMix = Math.min(1, this.zoomMix + this.bloomMix)
    const isZooming = this.zoomMix > 0
    const isFlat = flatMix > 0
    if (!isZooming) this.zoomPhase = 0
    // The user Speed sets the zoom rate, and the music speeds it up like it does Orbit.
    const levelsPerSecond = this.sections.user.speed.value * ZOOM_DOUBLINGS_PER_SPEED / Math.log2(ZOOM_RATIO) * getMusicSpeedMultiplier(audio)
    const levelStep = isZooming ? levelsPerSecond * (deltaTime / 1000) : 0
    // With Zoom on, Spin twists the chain into a spiral; the spin the twist does not cover turns the chain rigidly (logo-spiral.ts).
    this.twist = followTwist(this.twist, zoomOn ? twistForSpin(spinSpeed) : 0, deltaTime / 1000)
    // The chain turns about the focus point, so the dive stays on it: the rigid turn is zoomRoll and the twist adds a turn per level
    // (logo-spiral.ts). The plain logo turns about its middle. Flat, both are set in each solid's own matrix and the group never turns;
    // in 3D the group turns on its vertical axis, easing face-on while the chain is in.
    if (isZooming && !this.wasZooming) {
      this.zoomRoll = is3D ? 0 : this.bearing
      this.zoomTurn.follow(is3D ? undefined : this.bearingTurn)
    }
    this.wasZooming = isZooming
    const flatStarted = isFlat && !this.wasFlat
    if (flatStarted) this.heldTilt = is3D ? this.bearing : 0
    this.wasFlat = isFlat
    // A drag on the Spin dial turns the logo by the difference at once; the speed carries on from there.
    const { isLeaving } = this.sections
    const dialTurn = isLeaving ? 0 : this.headingFollower.takeTurn(this.bearing)
    // A preset load starts the zoom chain at the preset's bearing too, not turned on from wherever the last preset had it.
    const isPlaced = !isLeaving && logoHeading.placements !== this.placementsSeen
    this.zoomRoll = wrapAngle((isPlaced ? this.bearing : this.zoomRoll) + dialTurn)
    if (isPlaced) this.placementsSeen = logoHeading.placements
    this.bearing = wrapAngle(this.bearing + dialTurn + spin)
    if (isZooming) this.zoomRoll = wrapAngle(this.zoomRoll + rigidTurn(spin, this.twist, levelStep))
    // The bloom is always flat and turns in the screen plane by the logo's own heading, so the Spin dial's true north stands it upright
    // whatever its turn when it came in, and Spin and the dial turn it like the plain logo.
    const shownBearing = this.bearingTurn.show(this.bearing, own)
    this.bloomRoll = shownBearing
    this.shownZoomRoll = this.zoomTurn.show(this.zoomRoll, own)
    // Back to Single and still fading: start from the bearing (scaled by the fade, so the logo leaves face-on) and follow the spin without
    // wrapping, so the fade ends exactly on the bearing.
    if (!flatOn && this.wasFlatOn) this.releaseTilt = this.bearing - dialTurn - spin
    // A flat type picked again before the fade-out finished: ease face-on again from where the logo is now.
    if (flatOn && !this.wasFlatOn && !flatStarted) this.heldTilt = this.releaseTilt
    this.wasFlatOn = flatOn
    this.releaseTilt = flatOn ? this.heldTilt : this.releaseTilt + dialTurn + spin
    if (!isLeaving) logoHeading.report(this.bearing)
    const shownTilt = this.tiltTurn.show(isFlat ? this.releaseTilt * (1 - flatMix) : this.bearing, own)
    this.logo.rotation.y = is3D ? shownTilt : 0
    this.plain.group.matrix.fromArray(copyMatrix(1, is3D ? 0 : shownBearing, aspect, 0, 0))
    this.plain.group.matrixWorldNeedsUpdate = true
    // Turns toward where the camera has got to: its direction sets the way the logo leans (pad units, y down) and how
    // far it is through its swing sets how far. The angle at the edge of the swing also grows with Sway, but on a
    // curve (see SWAY_LEAN_EXPONENT), so a small Sway still leans clearly and none leans not at all.
    const range = this.sections.user.sway.value
    const steer = window.getCameraSteer?.() ?? { x: 0, y: 0 }
    const swayFactor = Math.pow(clamp(range / userConfig.sway_MAX, 0, 1), SWAY_LEAN_EXPONENT)
    // Leans toward the pad, like the fractal steers, unless Reverse Lean is on, which turns it the other way
    // (the same way the Orbit camera then goes).
    const leanDirection = this.sections.user.reverseLean.value ? -1 : 1
    const lean = logo.lean.value && range > 0 ? leanDirection * logoConfig.lean_MAX_RADIANS * swayFactor / range : 0
    this.pivot.rotation.set(
      clamp(steer.y, -range, range) * lean,
      clamp(steer.x, -range, range) * lean,
      // The head's tilt, on the pivot since a turn of the logo itself would shear it (its scale carries the image's shape). Three turns
      // counter-clockwise, and the lean above is applied after it.
      place ? -place.tilt : 0,
    )
    // Fades by how edge-on the faces are to the viewer, whether the turn came from the spin or the lean.
    this.faceNormal.set(0, 0, 1).applyQuaternion(this.logo.quaternion).applyQuaternion(this.pivot.quaternion)
    const faceOpacity = is3D
      ? THREE.MathUtils.smoothstep(Math.abs(this.faceNormal.z), FACE_FADE_END, FACE_FADE_START)
      : 1
    this.plain.update({ is3D, hasWalls: this.cut.hasWalls, opacity: (1 - flatMix) * this.opacity, faceOpacity })
    if (isZooming) this.zoomPhase = wrap01(this.zoomPhase + levelStep)
    // Run at zoomMix 0 too, which hides the chain.
    this.updateZoom({ x: logo.focusX.value, y: logo.focusY.value }, aspect, this.shownZoomRoll, this.zoomMix * this.opacity, faceOpacity)
    // The root's size on screen without the beat's swell, so a copy at the pixel cutoff does not flicker with the beat.
    const bufferHeight = this.renderer.getDrawingBufferSize(this.bufferSize).y
    const pxPerSize = bufferHeight * logoConfig.baseHeightFraction * Math.max(1, aspect)
    this.updateBloom(aspect, pxPerSize * logoSize, pxPerSize * logo.size.value, deltaTime, audio)
    // The Effects glow switch drives the logo too, with the same formula as the global bloom.
    const glow = window.config.effects.glow.value ? Math.min(1, beat.value * beat.energy) : 0
    this.glowing.forEach((material) => material.color.setScalar(1 + glow))
  }
}

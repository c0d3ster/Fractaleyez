import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { LayerSections } from '../../config/layerSections'
import type { Complex } from '../fractal-families'
import { JuliaShape, JuliaVisualizer } from '../julia-visualizer'
import { Layer } from './layer'

/** Fractal (Julia set) as a layer, drawn with the compositor's shared renderer. */
export class FractalLayer implements Layer {
  private readonly visualizer: JuliaVisualizer

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly sections: LayerSections<'fractal'>) {
    this.visualizer = new JuliaVisualizer(sections)
    this.visualizer.init()
  }

  render = (target: THREE.WebGLRenderTarget, deltaTime: number, audio: AudioSnapshot): void => {
    this.visualizer.update(deltaTime, audio)
    this.visualizer.renderTo(this.renderer, target)
  }

  /** Compiles the Type on screen; see JuliaVisualizer.compile. */
  compile = (): Promise<void> => this.visualizer.compile(this.renderer)

  /** Compiles one more fractal Type; false once all are ready. See JuliaVisualizer.compileNextFamily. */
  warmNext = (): Promise<boolean> => this.visualizer.compileNextFamily(this.renderer)

  setMaxIterations = (iterations: number): void => {
    this.visualizer.setMaxIterations(iterations)
  }

  getSteerPosition = (): { x: number; y: number } => this.visualizer.getSteerPosition()

  /** Tilts the fractal with a person's body (JuliaVisualizer.setLean). Set before the frame's render. */
  setLean = (angle: number): void => this.visualizer.setLean(angle)

  /** Moves the fractal's center toward a person's head (JuliaVisualizer.setTunnel). Set before the frame's render. */
  setTunnel = (x: number, y: number): void => this.visualizer.setTunnel(x, y)

  /** Whether it is fading out on the settings it was on with, so a new look's shape has to wait. */
  isLeaving = (): boolean => this.sections.isLeaving

  /** The shape pad's side of the fractal (see JuliaVisualizer); the pipeline gives it to the front-most one. */
  setShape = (re: number, im: number): void => this.visualizer.setShape(re, im)

  getShape = (): JuliaShape => this.visualizer.getShape()

  getManualShape = (): Complex | null => this.visualizer.getManualShape()

  clearShape = (): void => this.visualizer.clearShape()

  onShown = (): void => this.visualizer.settle()

  // A hidden layer is not updated, so a Switcheroo hop's Morph ghost would stay on the dimmed slider.
  onHidden = (): void => {
    this.visualizer.clearTourGhost()
  }

  // The visualizer tracks window size itself (uAspect); only the target size changes, and the compositor owns that.
  resize = (): void => {}

  dispose = (): void => {
    this.visualizer.dispose()
  }
}

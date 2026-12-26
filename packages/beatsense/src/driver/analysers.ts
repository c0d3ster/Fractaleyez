import { BEAT_NET_MODEL, BeatGrid } from '../grid'
import { BeatMonitor } from '../onset'
import { DrumHits } from '../drums'
import { KeyReader } from '../key'
import { RiserDetector, SweepDetector } from '../risers'
import { SectionTracker, loadSectionModel } from '../sections'
import { TempoTracker } from '../tempo'

/** The analysers the driver pushes every frame into, one of each. The package keeps no instances of its own, so the caller holds the set. */
export type Analysers = {
  beatMonitor: BeatMonitor
  tempoTracker: TempoTracker
  /** On `tempoTracker`, with the beat network for its phase. The driver pushes it each frame, right after the tracker. */
  beatGrid: BeatGrid
  sectionTracker: SectionTracker
  drumHits: DrumHits
  riserDetector: RiserDetector
  sweepDetector: SweepDetector
  /** The key of the music, from the pitch frames the front end sends twice a second. */
  keyReader: KeyReader
  /** Resolves once the section model has loaded into `sectionTracker`; until then it idles (state `quiet`). Offline callers await it. */
  sectionModelReady: Promise<void>
}

/** A fresh set wired the way the app runs it. `clock` is the beat monitor's, which defaults to `performance.now()`. */
export const createAnalysers = (clock?: () => number): Analysers => {
  const tempoTracker = new TempoTracker()
  const sectionTracker = new SectionTracker()
  return {
    beatMonitor: new BeatMonitor(clock),
    tempoTracker,
    beatGrid: new BeatGrid(tempoTracker, {}, BEAT_NET_MODEL),
    sectionTracker,
    drumHits: new DrumHits(),
    riserDetector: new RiserDetector(),
    sweepDetector: new SweepDetector(),
    keyReader: new KeyReader(),
    sectionModelReady: loadSectionModel().then(sectionTracker.setModel),
  }
}

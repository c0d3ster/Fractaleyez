import React from 'react'

import type { LayerType } from '../../config/configDefaults'
import { tourTarget } from '../../tour/tourTargets'
import { ParticleSpriteHud } from '../huds'
import { ConfigSectionItems } from './ConfigSectionItems'
import { ConfigVideoBody } from './ConfigVideoBody'
import type { ConfigContextValue } from './context/ConfigProvider'
import { FractalTypePicker } from './FractalTypePicker'
import { LayerTabs, useLayerSubTabs } from './LayerTabs'
import { LogoConfigBody } from './LogoConfigBody'
import { OrbitTypePicker } from './OrbitTypePicker'
import { PeopleConfigBody } from './PeopleConfigBody'
import { ShapePad } from './ShapePad'
import { usePickedSubTab } from './subTabBus'
import { FractalTypeKnobs, OrbitTypeKnobs } from './TypeKnobs'

type BodyProps = {
  onChange: ConfigContextValue['updateConfigItem']
  /** In the expanded view, where the Type pickers are laid out for its narrower column. */
  expanded?: boolean
}

/** One page, without sub-tabs: the Types, the pad with the path Morph follows, then Morph itself. */
const FractalBody = ({ onChange, expanded }: BodyProps): React.ReactElement => (
  <>
    <FractalTypePicker expanded={expanded} />
    <div {...tourTarget('morph')}>
      <FractalTypeKnobs><ConfigSectionItems name='fractal' only={['tour']} onChange={onChange} /></FractalTypeKnobs>
      <ConfigSectionItems name='fractal' only={['lockLayout']} onChange={onChange} />
      <FractalTypeKnobs><ShapePad /></FractalTypeKnobs>
    </div>
  </>
)

const OrbitBody = ({ onChange, expanded }: BodyProps): React.ReactElement => {
  const [picked, setPicked] = usePickedSubTab('orbit')
  const { tabs, current } = useLayerSubTabs('orbit', picked)
  return (
    <>
      <OrbitTypePicker expanded={expanded} />
      <LayerTabs layer='orbit' tabs={tabs} current={current} onPick={setPicked} />
      {current === 'shape' && (
        <div {...tourTarget('knobs')}>
          <OrbitTypeKnobs><ConfigSectionItems name='orbit' onChange={onChange} /></OrbitTypeKnobs>
        </div>
      )}
      {current === 'particles' && <ConfigSectionItems name='particle' onChange={onChange} />}
      {current === 'sprites' && <ParticleSpriteHud />}
    </>
  )
}

/** The clips, and beside them the People tab when the layer has it. */
const VideoBody = (): React.ReactElement => {
  const [picked, setPicked] = usePickedSubTab('video')
  const { tabs, current } = useLayerSubTabs('video', picked)
  return (
    <>
      <LayerTabs layer='video' tabs={tabs} current={current} onPick={setPicked} />
      {current === 'people' ? <PeopleConfigBody /> : <ConfigVideoBody />}
    </>
  )
}

/** What a layer holds, in its sidebar row and its column in the expanded view alike: its picker, then its sub-tabs. */
export const LayerBody = ({ type, onChange, expanded }: BodyProps & { type: LayerType }): React.ReactElement => {
  switch (type) {
  case 'video':
    return <VideoBody />
  case 'fractal':
    return <FractalBody onChange={onChange} expanded={expanded} />
  case 'orbit':
    return <OrbitBody onChange={onChange} expanded={expanded} />
  case 'logo':
    return <LogoConfigBody />
  }
}

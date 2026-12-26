import React, { useState } from 'react'

import type { LayerType } from '../../config/configDefaults'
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
import type { LayerSubTab } from './subTabs'

type BodyProps = {
  onChange: ConfigContextValue['updateConfigItem']
  /** In the expanded view, where the Type pickers are laid out for its narrower column. */
  expanded?: boolean
}

/** One page, without sub-tabs: the Types, the pad with the path the Tour follows, then the Tour itself. */
const FractalBody = ({ onChange, expanded }: BodyProps): React.ReactElement => (
  <>
    <FractalTypePicker expanded={expanded} />
    <ConfigSectionItems name='fractal' onChange={onChange} />
    <ShapePad />
  </>
)

const OrbitBody = ({ onChange, expanded }: BodyProps): React.ReactElement => {
  const [picked, setPicked] = useState<LayerSubTab | null>(null)
  const { tabs, current } = useLayerSubTabs('orbit', picked)
  return (
    <>
      <OrbitTypePicker expanded={expanded} />
      <LayerTabs layer='orbit' tabs={tabs} current={current} onPick={setPicked} />
      {current === 'shape' && <ConfigSectionItems name='orbit' onChange={onChange} />}
      {current === 'particles' && <ConfigSectionItems name='particle' onChange={onChange} />}
      {current === 'sprites' && <ParticleSpriteHud />}
    </>
  )
}

/** The clips, and beside them the People tab when the layer has it. */
const VideoBody = (): React.ReactElement => {
  const [picked, setPicked] = useState<LayerSubTab | null>(null)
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

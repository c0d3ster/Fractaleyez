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
import { ShapePad } from './ShapePad'
import type { LayerSubTab } from './subTabs'

type BodyProps = { onChange: ConfigContextValue['updateConfigItem'] }

/** One page, as in the sidebar: the Types, the pad with the path the Tour follows, then the Tour itself. */
const FractalBody = ({ onChange }: BodyProps): React.ReactElement => (
  <>
    <FractalTypePicker expanded />
    <ConfigSectionItems name='fractal' onChange={onChange} />
    <ShapePad />
  </>
)

const OrbitBody = ({ onChange }: BodyProps): React.ReactElement => {
  const [picked, setPicked] = useState<LayerSubTab | null>(null)
  const { tabs, current } = useLayerSubTabs('orbit', picked)
  return (
    <>
      <OrbitTypePicker expanded />
      <LayerTabs layer='orbit' tabs={tabs} current={current} onPick={setPicked} />
      {current === 'shape' && <ConfigSectionItems name='orbit' onChange={onChange} />}
      {current === 'particles' && <ConfigSectionItems name='particle' onChange={onChange} />}
      {current === 'sprites' && <ParticleSpriteHud />}
    </>
  )
}

/** What a layer's column in the expanded view holds: its picker, then its sub-tabs. */
export const LayerColumnBody = ({ type, onChange }: BodyProps & { type: LayerType }): React.ReactElement => {
  switch (type) {
  case 'video':
    return <ConfigVideoBody />
  case 'fractal':
    return <FractalBody onChange={onChange} />
  case 'orbit':
    return <OrbitBody onChange={onChange} />
  case 'logo':
    return <LogoConfigBody />
  }
}

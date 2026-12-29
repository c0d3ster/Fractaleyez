import React from 'react'

import { compareMarks, DROP_MATCH_MS, SPAN_MATCH_SHARE, type MarkMatch, type SongMarks } from '../recording/songMarks'

export const SOURCE_NAMES = { yours: 'Yours', live: 'Realtime now', realtime: 'Realtime file', lookahead: 'Lookahead', expert: 'Expert' } as const

const SOURCE_TITLES: Record<keyof typeof SOURCE_NAMES, string> = {
  yours: 'Your labels as they stand now. The ones you made by ear are kept beside them.',
  live: 'The real-time model in the repo now, run over the song when you opened it. It was trained on the expert-labelled songs, so it may have learned this one.',
  realtime: 'The real-time results that came in the results file.',
  lookahead: 'The model that hears the whole song first, from the results file.',
  expert: 'The dataset\'s expert labels.',
}

export type SourceKey = keyof typeof SOURCE_NAMES

export type Source = { key: SourceKey; marks: SongMarks }

type SourceTableProps = {
  /** Yours first. */
  sources: readonly Source[]
  hidden: ReadonlySet<SourceKey>
  onToggle: (key: SourceKey) => void
}

const matchText = ({ matched, yours, theirs }: MarkMatch): string => `${matched} of your ${yours} (marks ${theirs})`

/** Which sources the timeline shows, and how many of your labels as they stand now each one lines up with. */
export const SourceTable = ({ sources, hidden, onToggle }: SourceTableProps): React.ReactElement => {
  const yours = sources.find(({ key }) => key === 'yours')
  return (
    <table className='review-sources'>
      <thead>
        <tr>
          <th scope='col'>Show</th>
          <th scope='col' title={`Within ${DROP_MATCH_MS / 1000} s`}>Drops that line up</th>
          <th scope='col' title={`Sharing at least ${SPAN_MATCH_SHARE * 100}% of the time they cover together. A turnaround counts as part of its buildup.`}>Buildups that line up</th>
          <th scope='col' title={`Sharing at least ${SPAN_MATCH_SHARE * 100}% of the time they cover together`}>Breakdowns that line up</th>
        </tr>
      </thead>
      <tbody>
        {sources.map(({ key, marks }) => {
          const { drops, buildups, breakdowns } = compareMarks(yours?.marks ?? marks, marks)
          return (
            <tr key={key}>
              <th scope='row'>
                <label title={SOURCE_TITLES[key]}>
                  <input type='checkbox' checked={!hidden.has(key)} onChange={(): void => onToggle(key)} /> {SOURCE_NAMES[key]}
                </label>
              </th>
              {[drops, buildups, breakdowns].map((match, i) => <td key={i}>{key === 'yours' ? match.yours : matchText(match)}</td>)}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

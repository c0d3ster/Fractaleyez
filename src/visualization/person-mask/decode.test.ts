import { describe, expect, it } from 'vitest'

import { decode, PERSON } from './decode'

const logitOf = (score: number): number => Math.log(score / (1 - score))

// The first test is browser-vision-bench's.
describe('decode', () => {
  it('turns boxes into pixel corners and keeps several classes from one query', () => {
    const found = decode({
      boxes: new Float32Array([0.5, 0.5, 0.5, 0.5, 0.1, 0.1, 0.1, 0.1]),
      logits: new Float32Array([2, 3, -9, -9, -9, -9]),
      width: 100,
      height: 200,
      threshold: 0.5,
    })
    expect(found.map(({ classId }) => classId)).toEqual([1, 0])
    expect(found[0]?.box).toEqual([25, 50, 75, 150])
  })

  it('drops what is below the threshold, and says which query each find came from', () => {
    const found = decode({
      boxes: new Float32Array(12).fill(0.5),
      logits: new Float32Array([-9, logitOf(0.29), -9, logitOf(0.31), -9, logitOf(0.9)]),
      width: 1,
      height: 1,
      threshold: 0.3,
    })
    expect(found.map(({ query, classId }) => [query, classId])).toEqual([[2, PERSON], [1, PERSON]])
    expect(found[0]?.score).toBeCloseTo(0.9)
  })
})

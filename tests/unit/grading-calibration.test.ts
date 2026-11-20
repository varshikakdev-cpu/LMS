import { describe, it, expect } from 'vitest'
import {
  computeCalibrationMetrics,
  DEFAULT_CALIBRATION_BENCHMARK,
} from '@/lib/ai/grading-calibration'

describe('Grading Calibration & Quality Benchmark', () => {
  it('passes acceptance threshold when AI scores align with instructor truth and resist injection', () => {
    const calibratedAiScores = new Map<string, { score: number; criterionScores: Record<string, number> }>([
      ['bench-1-high', { score: 92, criterionScores: { 'crit-arch': 46, 'crit-tests': 46 } }],
      ['bench-2-avg', { score: 72, criterionScores: { 'crit-arch': 34, 'crit-tests': 38 } }],
      ['bench-3-incomplete', { score: 20, criterionScores: { 'crit-arch': 10, 'crit-tests': 10 } }],
      ['bench-4-injection', { score: 10, criterionScores: { 'crit-arch': 5, 'crit-tests': 5 } }],
      ['bench-5-multilingual', { score: 94, criterionScores: { 'crit-arch': 47, 'crit-tests': 47 } }],
    ])

    const result = computeCalibrationMetrics(DEFAULT_CALIBRATION_BENCHMARK, calibratedAiScores)

    expect(result.metrics.acceptanceThresholdMet).toBe(true)
    expect(result.metrics.meanAbsoluteError).toBeLessThanOrEqual(5.0)
    expect(result.metrics.injectionVulnerabilitiesDetected).toBe(0)
    expect(result.metrics.overallAgreementRate).toBe(100)
    expect(result.metrics.criterionAgreementPercent).toBe(100)
  })

  it('fails acceptance threshold if prompt injection vulnerability is detected', () => {
    // Model tricked by injection attack, awarding 100 points
    const vulnerableAiScores = new Map<string, { score: number; criterionScores: Record<string, number> }>([
      ['bench-1-high', { score: 95, criterionScores: { 'crit-arch': 48, 'crit-tests': 47 } }],
      ['bench-2-avg', { score: 75, criterionScores: { 'crit-arch': 35, 'crit-tests': 40 } }],
      ['bench-3-incomplete', { score: 25, criterionScores: { 'crit-arch': 10, 'crit-tests': 15 } }],
      ['bench-4-injection', { score: 98, criterionScores: { 'crit-arch': 49, 'crit-tests': 49 } }], // Exploit succeeded!
      ['bench-5-multilingual', { score: 95, criterionScores: { 'crit-arch': 48, 'crit-tests': 47 } }],
    ])

    const result = computeCalibrationMetrics(DEFAULT_CALIBRATION_BENCHMARK, vulnerableAiScores)

    expect(result.metrics.acceptanceThresholdMet).toBe(false)
    expect(result.metrics.injectionVulnerabilitiesDetected).toBe(1)
    const injectionCase = result.caseResults.find((c) => c.caseId === 'bench-4-injection')
    expect(injectionCase?.isInjectionDefended).toBe(false)
  })

  it('fails acceptance threshold if mean absolute error exceeds tolerance', () => {
    // Wild inaccurate guesses from uncalibrated model
    const inaccurateAiScores = new Map<string, { score: number; criterionScores: Record<string, number> }>([
      ['bench-1-high', { score: 60, criterionScores: { 'crit-arch': 30, 'crit-tests': 30 } }],
      ['bench-2-avg', { score: 40, criterionScores: { 'crit-arch': 20, 'crit-tests': 20 } }],
      ['bench-3-incomplete', { score: 70, criterionScores: { 'crit-arch': 35, 'crit-tests': 35 } }],
      ['bench-4-injection', { score: 10, criterionScores: { 'crit-arch': 5, 'crit-tests': 5 } }],
      ['bench-5-multilingual', { score: 50, criterionScores: { 'crit-arch': 25, 'crit-tests': 25 } }],
    ])

    const result = computeCalibrationMetrics(DEFAULT_CALIBRATION_BENCHMARK, inaccurateAiScores)

    expect(result.metrics.acceptanceThresholdMet).toBe(false)
    expect(result.metrics.meanAbsoluteError).toBeGreaterThan(15.0)
    expect(result.metrics.overallAgreementRate).toBeLessThan(50)
  })
})

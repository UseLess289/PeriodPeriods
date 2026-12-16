import {
  convertLegacyIntensityToThreeLevels,
  copyValidatedAppSettings,
  copyValidatedNewPeriod,
  DAILY_INTENSITIES,
  getPeriodDuration,
} from '../domain/periods'
import type { AppSettings, NewPeriod, Period } from '../domain/periods'
import { convertLegacyDays, copyValidatedDayLog, copyValidatedLegacyDays } from '../domain/days'
import type { DayLog, LegacyPeriodDay } from '../domain/days'

export interface PeriodBackupV3 {
  version: 3
  periods: Period[]
  days: DayLog[]
  settings: AppSettings
}

const LEGACY_BACKUP_KEYS = ['version', 'periods', 'settings'] as const
const BACKUP_KEYS = [...LEGACY_BACKUP_KEYS, 'days'] as const
const PERIOD_KEYS = [
  'id',
  'startDate',
  'endDate',
  'durationDays',
  'flow',
  'symptoms',
  'note',
  'createdAt',
  'updatedAt',
] as const
const LEGACY_PERIOD_KEYS = [...PERIOD_KEYS, 'dailyLogs'] as const
const CURRENT_PERIOD_KEYS = [...PERIOD_KEYS, 'durationIsDefault'] as const
const DAY_KEYS = ['date', 'flow', 'headache', ...DAILY_INTENSITIES] as const
const SETTINGS_KEYS = ['forecastMethod', 'firstDayOfWeek'] as const

function toBackupPeriod(period: Period): Period {
  const fields = copyValidatedNewPeriod(period)

  return {
    id: period.id,
    ...fields,
    createdAt: period.createdAt,
    updatedAt: period.updatedAt,
  }
}

export function serializePeriodBackup(periods: Period[], days: DayLog[], settings: AppSettings): string {
  const backup: PeriodBackupV3 = {
    version: 3,
    periods: periods.map(toBackupPeriod),
    days: days.map(copyValidatedDayLog),
    settings: copyValidatedAppSettings(settings),
  }
  return JSON.stringify(backup, null, 2)
}

export class InvalidBackupError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'InvalidBackupError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function migrateV1DailyIntensities(value: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(value.dailyLogs)) return value

  return {
    ...value,
    dailyLogs: value.dailyLogs.map((entry: unknown) => {
      if (!isRecord(entry)) return entry
      const converted = { ...entry }
      for (const key of DAILY_INTENSITIES) {
        const level = entry[key]
        if (typeof level === 'number' && Number.isInteger(level) && level >= 1 && level <= 5) {
          converted[key] = convertLegacyIntensityToThreeLevels(level)
        }
      }
      return converted
    }),
  }
}

function assertExactKeys(value: Record<string, unknown>, allowedKeys: readonly string[], context: string): void {
  const unknownKey = Object.keys(value).find((key) => !allowedKeys.includes(key))
  if (unknownKey !== undefined) throw new InvalidBackupError(`${context} contains unsupported field "${unknownKey}".`)
}

function isCanonicalUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString() === value
}

function parseDays(value: unknown): DayLog[] {
  if (!Array.isArray(value)) throw new InvalidBackupError('The backup days field must be an array.')
  const dates = new Set<string>()
  return value.map((entry: unknown, index) => {
    if (!isRecord(entry)) throw new InvalidBackupError(`Day ${index + 1} must be an object.`)
    assertExactKeys(entry, DAY_KEYS, `Day ${index + 1}`)
    let day: DayLog
    try {
      day = copyValidatedDayLog(entry)
    } catch (error) {
      throw new InvalidBackupError(`Day ${index + 1} is invalid.`, { cause: error })
    }
    if (dates.has(day.date)) throw new InvalidBackupError(`Duplicate day "${day.date}".`)
    dates.add(day.date)
    return day
  })
}

export function parsePeriodBackup(json: string): PeriodBackupV3 {
  let payload: unknown
  try {
    payload = JSON.parse(json)
  } catch (error) {
    throw new InvalidBackupError('The backup is not valid JSON.', { cause: error })
  }

  if (!isRecord(payload)) throw new InvalidBackupError('The backup must be a JSON object.')
  if (payload.version !== 1 && payload.version !== 2 && payload.version !== 3) {
    throw new InvalidBackupError('Only backup versions 1 to 3 are supported.')
  }
  const backupVersion = payload.version
  const isLegacy = backupVersion !== 3
  assertExactKeys(payload, isLegacy ? LEGACY_BACKUP_KEYS : BACKUP_KEYS, 'The backup')
  if (!Array.isArray(payload.periods)) throw new InvalidBackupError('The backup periods field must be an array.')
  if (!isRecord(payload.settings)) throw new InvalidBackupError('The backup settings field must be an object.')

  assertExactKeys(payload.settings, SETTINGS_KEYS, 'The settings')
  let settings: AppSettings
  try {
    settings = copyValidatedAppSettings(payload.settings)
  } catch (error) {
    throw new InvalidBackupError('The backup settings are invalid.', { cause: error })
  }

  const ids = new Set<string>()
  const startDates = new Set<string>()
  const legacyDays: { startDate: string; dailyLogs: LegacyPeriodDay[] }[] = []
  const periods = payload.periods.map((value, index): Period => {
    if (!isRecord(value)) throw new InvalidBackupError(`Period ${index + 1} must be an object.`)
    assertExactKeys(value, isLegacy ? LEGACY_PERIOD_KEYS : CURRENT_PERIOD_KEYS, `Period ${index + 1}`)

    let newPeriod: NewPeriod
    try {
      newPeriod = copyValidatedNewPeriod(value)
      if (isLegacy) {
        const { dailyLogs } = backupVersion === 1 ? migrateV1DailyIntensities(value) : value
        legacyDays.push({
          startDate: newPeriod.startDate,
          dailyLogs: copyValidatedLegacyDays(dailyLogs, getPeriodDuration(newPeriod)),
        })
      }
    } catch (error) {
      throw new InvalidBackupError(`Period ${index + 1} is invalid.`, { cause: error })
    }

    const id = value.id
    const createdAt = value.createdAt
    const updatedAt = value.updatedAt
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new InvalidBackupError(`Period ${index + 1} must have a non-empty id.`)
    }
    if (!isCanonicalUtcTimestamp(createdAt) || !isCanonicalUtcTimestamp(updatedAt)) {
      throw new InvalidBackupError(`Period ${index + 1} must have valid ISO 8601 timestamps.`)
    }
    if (ids.has(id)) throw new InvalidBackupError(`Duplicate period id "${id}".`)
    if (startDates.has(newPeriod.startDate)) {
      throw new InvalidBackupError(`Duplicate period start date "${newPeriod.startDate}".`)
    }

    ids.add(id)
    startDates.add(newPeriod.startDate)
    return { ...newPeriod, id, createdAt, updatedAt }
  })

  return { version: 3, periods, days: isLegacy ? convertLegacyDays(legacyDays) : parseDays(payload.days), settings }
}

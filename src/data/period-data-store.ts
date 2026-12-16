import Dexie, { type Table } from 'dexie'
import {
  convertLegacyIntensityToThreeLevels,
  copyValidatedAppSettings,
  DAILY_INTENSITIES,
  DEFAULT_SETTINGS,
  hasDailyObservation,
  normalizePeriod,
} from '../domain/periods'
import type { AppSettings, NewPeriod, Period, PeriodChanges } from '../domain/periods'
import { convertLegacyDays, copyValidatedDayLog } from '../domain/days'
import type { DayLog, LegacyPeriodDay } from '../domain/days'
import { parsePeriodBackup, serializePeriodBackup } from './period-backup'
import { parsePeriodCsv } from './period-csv'
import { parseFloExport } from './flo-import'

export { InvalidBackupError } from './period-backup'
export { InvalidPeriodCsvError } from './period-csv'
export { InvalidFloExportError } from './flo-import'

interface SettingsRow {
  key: 'app'
  value: AppSettings
}

type LegacyPeriod = Period & { dailyLogs?: LegacyPeriodDay[] }

class PeriodDatabase extends Dexie {
  periods!: Table<Period, string>
  days!: Table<DayLog, string>
  settings!: Table<SettingsRow, string>

  constructor(name: string) {
    super(name)
    this.version(1).stores({
      periods: 'id,&startDate',
      settings: 'key',
    })
    this.version(2)
      .stores({ periods: 'id,&startDate', settings: 'key' })
      .upgrade((transaction) =>
        transaction
          .table<Period>('periods')
          .toCollection()
          .modify((period) => {
            period.durationDays = normalizePeriod(period).durationDays
            delete period.endDate
          }),
      )
    this.version(3)
      .stores({ periods: 'id,&startDate', settings: 'key' })
      .upgrade((transaction) =>
        transaction
          .table<LegacyPeriod>('periods')
          .toCollection()
          .modify((period) => {
            period.dailyLogs?.forEach((entry) => {
              for (const key of DAILY_INTENSITIES) {
                const level = entry[key]
                if (level !== undefined) entry[key] = convertLegacyIntensityToThreeLevels(level)
              }
            })
          }),
      )
    this.version(4)
      .stores({ periods: 'id,&startDate', days: 'date', settings: 'key' })
      .upgrade(async (transaction) => {
        const periods = transaction.table<LegacyPeriod>('periods')
        await transaction.table<DayLog>('days').bulkPut(convertLegacyDays(await periods.toArray()))
        await periods.toCollection().modify((period) => {
          delete period.dailyLogs
        })
      })
  }
}

export type PeriodCsvPreview = {
  readonly periods: readonly NewPeriod[]
  readonly conflictingStartDates: readonly string[]
}

export interface PeriodDataStore {
  addPeriod(input: NewPeriod): Promise<Period>
  addPeriods(inputs: NewPeriod[]): Promise<Period[]>
  deletePeriod(id: string): Promise<boolean>
  getPeriod(id: string): Promise<Period | undefined>
  getPeriods(): Promise<Period[]>
  getDayLogs(): Promise<DayLog[]>
  /** Replaces everything logged for that date; a log without observations clears it. */
  saveDayLog(log: DayLog): Promise<DayLog>
  getSettings(): Promise<AppSettings>
  saveSettings(settings: AppSettings): Promise<AppSettings>
  exportBackup(): Promise<string>
  importBackup(json: string): Promise<void>
  previewPeriodCsv(csv: string): Promise<PeriodCsvPreview>
  importPeriodCsv(csv: string): Promise<Period[]>
  previewFloExport(json: string): Promise<PeriodCsvPreview>
  importFloExport(json: string): Promise<Period[]>
  updatePeriod(id: string, changes: PeriodChanges): Promise<Period>
  close(): void
}

export class DuplicatePeriodStartError extends Error {
  constructor(startDate: string) {
    super(`Une période existe déjà pour le ${startDate}.`)
    this.name = 'DuplicatePeriodStartError'
  }
}

export class PeriodNotFoundError extends Error {
  constructor(id: string) {
    super(`Aucune période ne correspond à l’identifiant ${id}.`)
    this.name = 'PeriodNotFoundError'
  }
}

function isConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'ConstraintError'
}

function readPeriods(database: PeriodDatabase): Promise<Period[]> {
  return database.periods.orderBy('startDate').toArray()
}

function readDayLogs(database: PeriodDatabase): Promise<DayLog[]> {
  return database.days.orderBy('date').toArray()
}

async function readSettings(database: PeriodDatabase): Promise<AppSettings> {
  const row = await database.settings.get('app')
  return row ? { ...row.value } : { ...DEFAULT_SETTINGS }
}

export function createPeriodDataStore(databaseName = 'PeriodPeriods'): PeriodDataStore {
  const database = new PeriodDatabase(databaseName)

  const store: PeriodDataStore = {
    async addPeriod(input) {
      const fields = normalizePeriod(input)

      const now = new Date().toISOString()
      const period: Period = {
        ...fields,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      }

      return database.transaction('rw', database.periods, async () => {
        const duplicate = await database.periods.where('startDate').equals(period.startDate).first()
        if (duplicate) throw new DuplicatePeriodStartError(period.startDate)

        await database.periods.add(period)
        return period
      })
    },

    async addPeriods(inputs) {
      const fields = inputs.map(normalizePeriod)
      const seenStarts = new Set<string>()
      for (const { startDate } of fields) {
        if (seenStarts.has(startDate)) throw new DuplicatePeriodStartError(startDate)
        seenStarts.add(startDate)
      }

      if (fields.length === 0) return []

      const now = new Date().toISOString()
      const periods: Period[] = fields.map((periodFields) => ({
        ...periodFields,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      }))

      return database.transaction('rw', database.periods, async () => {
        for (const period of periods) {
          const duplicate = await database.periods.where('startDate').equals(period.startDate).first()
          if (duplicate) throw new DuplicatePeriodStartError(period.startDate)
        }

        await database.periods.bulkAdd(periods)
        return periods.sort((left, right) => left.startDate.localeCompare(right.startDate))
      })
    },

    deletePeriod(id) {
      return database.transaction('rw', database.periods, async () => {
        const current = await database.periods.get(id)
        if (!current) return false

        await database.periods.delete(id)
        return true
      })
    },

    getPeriod(id) {
      return database.periods.get(id)
    },

    getPeriods() {
      return readPeriods(database)
    },

    getDayLogs() {
      return readDayLogs(database)
    },

    async saveDayLog(log) {
      const value = copyValidatedDayLog(log)
      if (hasDailyObservation(value)) await database.days.put(value)
      else await database.days.delete(value.date)
      return value
    },

    getSettings() {
      return readSettings(database)
    },

    async saveSettings(settings) {
      const value = copyValidatedAppSettings(settings)
      await database.settings.put({ key: 'app', value })
      return value
    },

    exportBackup() {
      return database.transaction('r', database.periods, database.days, database.settings, async () => {
        const [periods, days, settings] = await Promise.all([
          readPeriods(database),
          readDayLogs(database),
          readSettings(database),
        ])
        return serializePeriodBackup(periods, days, settings)
      })
    },

    async importBackup(json) {
      const backup = parsePeriodBackup(json)

      await database.transaction('rw', database.periods, database.days, database.settings, async () => {
        await database.periods.clear()
        await database.days.clear()
        if (backup.periods.length > 0) {
          await database.periods.bulkAdd(
            backup.periods.map(({ id, createdAt, updatedAt, ...fields }) => ({
              ...normalizePeriod(fields),
              id,
              createdAt,
              updatedAt,
            })),
          )
        }
        await database.days.bulkAdd(backup.days)
        await database.settings.put({ key: 'app', value: backup.settings })
      })
    },

    async previewPeriodCsv(csv) {
      const periods = parsePeriodCsv(csv)
      const conflicts = await database.periods
        .where('startDate')
        .anyOf(periods.map(({ startDate }) => startDate))
        .toArray()
      return { periods, conflictingStartDates: conflicts.map(({ startDate }) => startDate) }
    },

    async importPeriodCsv(csv) {
      return store.addPeriods(parsePeriodCsv(csv))
    },

    async previewFloExport(json) {
      const periods = parseFloExport(json)
      const conflicts = await database.periods
        .where('startDate')
        .anyOf(periods.map(({ startDate }) => startDate))
        .toArray()
      return { periods, conflictingStartDates: conflicts.map(({ startDate }) => startDate) }
    },

    async importFloExport(json) {
      return store.addPeriods(parseFloExport(json))
    },

    async updatePeriod(id, changes) {
      try {
        return await database.transaction('rw', database.periods, async () => {
          const current = await database.periods.get(id)
          if (!current) throw new PeriodNotFoundError(id)

          const recordsEnd = changes.endDate !== undefined || changes.durationDays !== undefined
          const fields = normalizePeriod({
            ...current,
            ...(recordsEnd ? { durationIsDefault: undefined } : {}),
            ...changes,
            ...(changes.endDate === undefined ? {} : { durationDays: undefined }),
          })
          const updated: Period = {
            ...fields,
            id: current.id,
            createdAt: current.createdAt,
            updatedAt: new Date().toISOString(),
          }
          await database.periods.put(updated)
          return updated
        })
      } catch (error) {
        if (isConstraintError(error) && changes.startDate !== undefined) {
          throw new DuplicatePeriodStartError(changes.startDate)
        }
        throw error
      }
    },

    close() {
      database.close()
    },
  }

  return store
}

import { useRef, useState } from 'react'
import { serializeAnalysisExport } from '../../data/analysis-export'
import type { CivilDate, Period } from '../../domain/periods'
import type { DayLog } from '../../domain/days'
import type { Locale } from '../shared/format-civil-date'

const prompts = {
  fr: 'Analyse le fichier JSON joint. startDay et day comptent les jours depuis le premier début enregistré, qui vaut 0 ; sans début enregistré, ils partent de la première observation. durationDays est la durée des règles ; durationIsDefault signale une durée supposée de 5 jours ou moins, et non une fin observée. days contient les observations de tout le cycle, y compris hors règles ; day peut être négatif. flowIntensity, headacheIntensity, crampsIntensity et fatigueIntensity mesurent le flux, les maux de tête, les crampes et la fatigue de 1 (léger) à 3 (intense). Les anciens champs flow (light, medium, heavy) et headache (vrai ou faux) utilisent une autre échelle : présente-les séparément. Résume les intervalles entre débuts et les tendances par jour du cycle, en indiquant les effectifs. Ne traite pas les données manquantes comme des absences. Signale les limites et ne pose pas de diagnostic.',
  en: 'Analyze the attached JSON file. startDay and day count days from the first recorded start, which is 0; without a recorded start, they count from the first observation. durationDays is the period length; durationIsDefault marks an assumed length of 5 days or less, not an observed end. days contains observations from the whole cycle, including outside periods; day can be negative. flowIntensity, headacheIntensity, crampsIntensity, and fatigueIntensity rate flow, headaches, cramps, and fatigue from 1 (mild) to 3 (intense). The older flow (light, medium, heavy) and headache (true or false) fields use different scales: report them separately. Summarize the intervals between starts and patterns by cycle day, showing sample sizes. Do not treat missing data as absence. Explain limitations and do not diagnose.',
}

export function AnalysisExportView({
  periods,
  dayLogs,
  today,
  locale,
}: {
  periods: Period[]
  dayLogs: DayLog[]
  today: CivilDate
  locale: Locale
}) {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const hasData = periods.some(({ startDate }) => startDate <= today) || dayLogs.some(({ date }) => date <= today)
  const promptField = useRef<HTMLTextAreaElement>(null)
  const [copyStatus, setCopyStatus] = useState('')

  function download() {
    const data = serializeAnalysisExport(periods, dayLogs, today)
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'periodperiods-analysis.json'
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1_000)
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompts[locale])
      setCopyStatus(text('Prompt copié.', 'Prompt copied.'))
    } catch {
      promptField.current?.focus()
      promptField.current?.select()
      setCopyStatus(
        text(
          'Le texte est sélectionné. Tu peux le copier manuellement.',
          'The text is selected. You can copy it manually.',
        ),
      )
    }
  }

  return (
    <section className="settings-preferences analysis-export" aria-labelledby="analysis-export-title">
      <h2 id="analysis-export-title">{text('Exporter pour analyse', 'Export for analysis')}</h2>
      <p>
        {text(
          'L’export remplace les dates par des jours relatifs et exclut les identifiants, les horodatages et les textes libres. Il contient encore des données de santé. Rien n’est envoyé automatiquement : vérifie le fichier avant de le joindre au prompt dans l’outil de ton choix.',
          'The export uses relative days and omits identifiers, timestamps, and free text. It still contains health data. Nothing is sent automatically: review the file before attaching it to the prompt in a tool of your choice.',
        )}
      </p>
      <button className="secondary-button" type="button" onClick={download} disabled={!hasData}>
        {text('Télécharger les données sans dates', 'Download data without dates')}
      </button>
      {!hasData && <p>{text('Aucune donnée à exporter.', 'Nothing to export.')}</p>}
      <details className="analysis-prompt-disclosure">
        <summary>{text('Afficher le prompt d’analyse', 'View analysis prompt')}</summary>
        <label htmlFor="analysis-prompt">{text('Prompt d’analyse', 'Analysis prompt')}</label>
        <textarea id="analysis-prompt" ref={promptField} readOnly rows={6} value={prompts[locale]} />
        <button className="secondary-button" type="button" onClick={copyPrompt}>
          {text('Copier le prompt', 'Copy prompt')}
        </button>
        <p role="status">{copyStatus}</p>
      </details>
    </section>
  )
}

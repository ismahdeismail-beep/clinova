// Crawler scheduler — manages crawl state, triggers, and progress tracking.
import { adminSupabase } from '../../server/adminClient'
import type { CrawlStatus, CrawlReport } from '../../types/crawler'
import { fetchAllRows, getImageStats } from './drugImageService'
import { loadState, saveState, type CrawlerState } from './state'
import { crawlDrug, crawlAllMissing } from './imageCrawler'

export { type CrawlerState }

export function getCrawlStatus(): CrawlStatus {
  const state = loadState()
  return {
    last_crawl: state.last_crawl,
    run_count: state.run_count,
    crawled_count: state.crawled_drugs.length,
    failed_count: state.failed_drugs.length,
    pending_count: state.pending_drugs.length,
  }
}

export async function getLiveCrawlStatus(): Promise<CrawlStatus> {
  const state = loadState()
  const stats = await getImageStats()
  return {
    last_crawl: state.last_crawl,
    run_count: state.run_count,
    crawled_count: stats.unique_drugs,
    failed_count: state.failed_drugs.length,
    pending_count: stats.missing_count,
  }
}

function emptyReport(timestamp: string, failures: string[] = []): CrawlReport {
  return {
    timestamp,
    summary: {
      medicines_searched: 0,
      images_found: 0,
      images_accepted: 0,
      images_rejected: 0,
      duplicates_removed: 0,
      processing_time_seconds: 0,
      coverage_percentage: 0,
      storage_used_mb: 0,
    },
    rejection_reasons: {},
    failures,
  }
}

export async function triggerCrawl(
  drugIds?: string[],
): Promise<{ ok: boolean; message: string; report?: CrawlReport }> {
  try {
    const now = new Date().toISOString()
    if (!adminSupabase) throw new Error('Supabase admin client not configured')

    if (!drugIds || drugIds.length === 0) {
      const report = await crawlAllMissing()
      return {
        ok: true,
        message: `Crawl completed: ${report.medicines_searched} medicines searched, ${report.images_accepted} images accepted`,
        report: {
          ...emptyReport(now, report.failures),
          summary: {
            ...emptyReport(now).summary,
            medicines_searched: report.medicines_searched,
            images_found: report.images_found,
            images_accepted: report.images_accepted,
            images_rejected: report.images_rejected,
            duplicates_removed: report.duplicates_removed,
            coverage_percentage: report.coverage_percentage,
          },
        },
      }
    }

    const monographs = await fetchAllRows(
      adminSupabase,
      'drug_monographs',
      'id, name, generic_name',
    )
    const byId = new Map<string, any>()
    const byName = new Map<string, any>()
    for (const drug of monographs) {
      byId.set(drug.id, drug)
      for (const key of [drug.generic_name, drug.name]) {
        if (key) byName.set(String(key).trim().toLowerCase(), drug)
      }
    }

    const targets: { id: string; name: string }[] = []
    const failures: string[] = []
    for (const input of drugIds) {
      const key = String(input || '').trim()
      const drug = byId.get(key) || byName.get(key.toLowerCase())
      if (!drug) {
        failures.push(`${key}: no matching monograph`)
        continue
      }
      targets.push({
        id: drug.id as string,
        name: (drug.generic_name || drug.name || drug.id) as string,
      })
    }
    const uniqueTargets = [...new Map(targets.map((t) => [t.id, t])).values()]
    if (uniqueTargets.length === 0) {
      return {
        ok: false,
        message: 'No matching monographs to crawl',
        report: emptyReport(now, failures),
      }
    }

    const state = loadState()
    state.last_crawl = now
    state.run_count = state.run_count + 1
    state.pending_drugs = uniqueTargets.map((t) => t.id)

    const existing = await fetchAllRows(adminSupabase, 'drug_images', 'hash')
    const existingHashes = new Set(existing.map((r: any) => r.hash as string).filter(Boolean))

    let totalFound = 0
    let totalAccepted = 0
    let totalRejected = 0

    for (const { id: drugId, name: genericName } of uniqueTargets) {
      try {
        const stats = await crawlDrug(drugId, genericName, undefined, '', existingHashes)
        totalFound += stats.found
        totalAccepted += stats.accepted
        totalRejected += stats.rejected
        failures.push(...stats.failures)

        if (stats.accepted > 0) {
          if (!state.crawled_drugs.includes(drugId)) state.crawled_drugs.push(drugId)
        } else if (!state.failed_drugs.includes(drugId)) {
          state.failed_drugs.push(drugId)
        }
      } catch (e: any) {
        failures.push(`${drugId}: ${e.message}`)
        if (!state.failed_drugs.includes(drugId)) state.failed_drugs.push(drugId)
      }
    }

    state.pending_drugs = []
    saveState(state)

    let coverage = 0
    try {
      coverage = (await getImageStats()).coverage_percentage
    } catch (e) {
      console.error('Failed to compute image coverage:', e)
    }

    return {
      ok: true,
      message: `Crawl completed: ${totalAccepted} images accepted, ${totalRejected} rejected`,
      report: {
        ...emptyReport(now, failures),
        summary: {
          ...emptyReport(now).summary,
          medicines_searched: uniqueTargets.length,
          images_found: totalFound,
          images_accepted: totalAccepted,
          images_rejected: totalRejected,
          coverage_percentage: coverage,
        },
      },
    }
  } catch (e: any) {
    return { ok: false, message: e.message }
  }
}

export async function getCrawlReport(): Promise<CrawlReport | null> {
  try {
    const stats = await getImageStats()
    const state = loadState()
    return {
      timestamp: state.last_crawl || new Date().toISOString(),
      summary: {
        medicines_searched: stats.total_monographs,
        images_found: stats.total_images,
        images_accepted: stats.total_images,
        images_rejected: stats.rejected_images,
        duplicates_removed: 0,
        processing_time_seconds: 0,
        coverage_percentage: stats.coverage_percentage,
        storage_used_mb: 0,
      },
      rejection_reasons: {},
      failures: state.failed_drugs,
    }
  } catch (e) {
    console.error('Failed to build crawl report:', e)
    return null
  }
}

import type { ScheduledEvent } from 'aws-lambda';
import { errorFields, log } from '../lib/logger';
import { runExtractionJob, type ExtractionJob } from '../services/conversations';
import { runDeadlineMonitor } from '../services/monitor';

/** Async-invoked by the API Lambda: runs Bedrock extraction for one conversation. */
export async function extractHandler(event: ExtractionJob): Promise<void> {
  if (event?.task !== 'extract' || !event.userId || !event.conversationId) {
    log.warn('extraction.bad_event', { event: JSON.stringify(event).slice(0, 300) });
    return;
  }
  await runExtractionJob(event);
}

/** Invoked by an EventBridge schedule: detects overdue / due-soon commitments for all users. */
export async function monitorHandler(event: ScheduledEvent): Promise<{ ok: boolean }> {
  try {
    const result = await runDeadlineMonitor({ now: event?.time ? new Date(event.time) : new Date() });
    return { ok: true, ...result };
  } catch (err) {
    log.error('monitor.failed', errorFields(err));
    throw err;
  }
}

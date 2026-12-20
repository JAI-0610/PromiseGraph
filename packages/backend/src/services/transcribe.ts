import { GetTranscriptionJobCommand, StartTranscriptionJobCommand, TranscribeClient, type MediaFormat } from '@aws-sdk/client-transcribe';
import { config } from '../config';
import { log } from '../lib/logger';

interface TranscribeJson {
  results?: {
    transcripts?: { transcript?: string }[];
    speaker_labels?: {
      segments?: {
        speaker_label?: string;
        items?: { start_time?: string; end_time?: string }[];
      }[];
    };
    items?: {
      start_time?: string;
      end_time?: string;
      type?: string;
      alternatives?: { content?: string }[];
    }[];
  };
}

export function isAudioKey(key: string): boolean {
  return /\.(mp3|wav|m4a|webm|ogg|mp4|mov)$/i.test(key);
}

export function isImageKey(key: string): boolean {
  return /\.(png|jpe?g|webp)$/i.test(key);
}

export function isVideoKey(key: string): boolean {
  return /\.(mp4|mov|webm)$/i.test(key);
}

function mediaFormatForKey(key: string): MediaFormat {
  const lower = key.toLowerCase();
  if (lower.endsWith('.wav')) return 'wav';
  if (lower.endsWith('.m4a') || lower.endsWith('.mp4') || lower.endsWith('.mov')) return 'mp4';
  if (lower.endsWith('.webm')) return 'webm';
  if (lower.endsWith('.ogg')) return 'ogg';
  return 'mp3';
}

/** Formats Amazon Transcribe speaker-diarized JSON into "Speaker N: text" lines. */
export function formatDiarizedTranscript(json: TranscribeJson): string {
  const results = json.results;
  const segments = results?.speaker_labels?.segments ?? [];
  const items = results?.items ?? [];

  if (!segments.length || !items.length) {
    return results?.transcripts?.[0]?.transcript?.trim() ?? '';
  }

  const timeToSpeaker = new Map<string, string>();
  for (const seg of segments) {
    const label = (seg.speaker_label ?? 'spk_0').replace(/^spk_/, 'Speaker ');
    for (const it of seg.items ?? []) {
      if (it.start_time) timeToSpeaker.set(it.start_time, label);
    }
  }

  const lines: string[] = [];
  let currentSpeaker: string | null = null;
  let tokens: string[] = [];

  const flush = () => {
    const text = tokens.join('').trim();
    if (text && currentSpeaker) lines.push(`${currentSpeaker}: ${text}`);
    tokens = [];
  };

  for (const item of items) {
    const word = item.alternatives?.[0]?.content ?? '';
    if (!word) continue;
    if (item.type === 'punctuation') {
      tokens.push(word);
      continue;
    }
    const spk: string = (item.start_time && timeToSpeaker.get(item.start_time)) || currentSpeaker || 'Speaker 0';
    if (currentSpeaker && spk !== currentSpeaker) {
      flush();
    }
    currentSpeaker = spk;
    if (tokens.length > 0) tokens.push(' ');
    tokens.push(word);
  }
  flush();
  return lines.join('\n').trim() || (results?.transcripts?.[0]?.transcript?.trim() ?? '');
}

let client: TranscribeClient | null = null;

/**
 * Starts an Amazon Transcribe job with speaker diarization for an S3 audio object
 * and polls until completion.
 */
export async function transcribeAudioFromS3(bucket: string, key: string, conversationId: string): Promise<string> {
  client ??= new TranscribeClient({ region: config.region });
  const jobName = `pg-${conversationId}-${Date.now()}`.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 200);
  const mediaUri = `s3://${bucket}/${key}`;

  await client.send(
    new StartTranscriptionJobCommand({
      TranscriptionJobName: jobName,
      LanguageCode: 'en-US',
      MediaFormat: mediaFormatForKey(key),
      Media: { MediaFileUri: mediaUri },
      Settings: { ShowSpeakerLabels: true, MaxSpeakerLabels: 10 },
    }),
  );
  log.info('transcribe.started', { conversationId, jobName, key });

  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3_000));
    const res = await client.send(new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }));
    const job = res.TranscriptionJob;
    if (!job) throw new Error('Amazon Transcribe job status unavailable');
    if (job.TranscriptionJobStatus === 'COMPLETED') {
      const uri = job.Transcript?.TranscriptFileUri;
      if (!uri) throw new Error('Amazon Transcribe returned no transcript URI');
      const r = await fetch(uri);
      if (!r.ok) throw new Error(`Failed to fetch transcript (${r.status})`);
      const parsed = (await r.json()) as TranscribeJson;
      const formatted = formatDiarizedTranscript(parsed);
      if (!formatted) throw new Error('Audio contained no recognizable speech');
      log.info('transcribe.completed', { conversationId, jobName, chars: formatted.length });
      return formatted;
    }
    if (job.TranscriptionJobStatus === 'FAILED') {
      throw new Error(job.FailureReason || 'Amazon Transcribe failed');
    }
  }
  throw new Error('Audio transcription timed out');
}

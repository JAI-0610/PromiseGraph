import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, AudioLines, CircleCheck, CircleX, FileText, MessageSquareText, Mic, NotebookPen, Sparkles, Square, Upload, X } from 'lucide-react';
import { LIMITS, type ConversationSourceType } from '@promisegraph/shared';
import { api, browserTimezone } from '../lib/api';
import { timeAgo, today } from '../lib/format';
import { useConversations, useInvalidateAll, useProjects, useSystem } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Badge, Button, Card, CardHeader, Input, Label, ProviderBadge, Textarea, cx } from '../components/ui';

const DEMO = `Alex: I'll finish the payment integration by Friday.

John: I'll review the code tomorrow.

Sarah: I'll send the final design before Monday.

Alex: I'll also fix the authentication issue next Tuesday.`;

const TRICKY = `Maria: Can you send over the contract draft?
Dev: Sure — Maria, I'll send the contract draft by Wednesday.
Tom: We should probably refactor the billing module at some point.
Tom: If I get time I'll look at the flaky checkout test.
Dev: I'm going to lunch, back in an hour.
Lena: I'll try to finish the onboarding copy this week.
Action item: Priya to update the incident runbook by Dec 20`;

const TABS: { id: ConversationSourceType; label: string; icon: React.ReactNode; placeholder: string }[] = [
  { id: 'paste', label: 'Chat / email', icon: <MessageSquareText className="size-4" />, placeholder: 'Alex: I’ll send the proposal tomorrow.\nJohn: Thanks! I’ll review it by Friday.' },
  { id: 'meeting-notes', label: 'Meeting notes', icon: <NotebookPen className="size-4" />, placeholder: 'Sprint planning — Dec 12\n- Action item: Priya to update the runbook by Friday\n- Alex will ship the hotfix tomorrow' },
  { id: 'transcript', label: 'Transcript', icon: <Mic className="size-4" />, placeholder: 'Paste a call transcript (plain text, WebVTT or SRT).' },
  { id: 'audio', label: 'Voice / audio', icon: <AudioLines className="size-4" />, placeholder: 'Click "Start live mic" to dictate or record a meeting snippet, or upload an audio file for Amazon Transcribe.' },
  { id: 'upload', label: 'Upload file', icon: <Upload className="size-4" />, placeholder: '' },
];

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export function Capture() {
  const navigate = useNavigate();
  const invalidate = useInvalidateAll();
  const { data: system } = useSystem();
  const { data: projects = [] } = useProjects();
  const { data: conversations = [] } = useConversations();
  const [tab, setTab] = useState<ConversationSourceType>('paste');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(today());
  const [project, setProject] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [recording, setRecording] = useState(false);
  const [speakerTag, setSpeakerTag] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const speechRef = useRef<SpeechRecLike | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    return () => {
      speechRef.current?.stop();
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') mediaRecRef.current.stop();
    };
  }, []);

  const analyze = useMutation({
    mutationFn: async () => {
      let s3Key: string | undefined;
      if (tab === 'upload') {
        if (!file) throw new Error('Choose a file to upload');
        s3Key = await api.upload(file);
      } else if (tab === 'audio' && audioFile) {
        if (system?.fileStorage !== 's3') {
          throw new Error('Audio file transcription requires Amazon S3 + Amazon Transcribe in AWS mode. Use Live Mic recording locally.');
        }
        s3Key = await api.upload(audioFile);
      }
      return api.analyze({
        title: title.trim() || (file ? file.name : audioFile ? audioFile.name : undefined),
        text: tab === 'upload' || (tab === 'audio' && audioFile) ? undefined : text,
        s3Key,
        sourceType: tab,
        conversationDate: date,
        timezone: browserTimezone,
        defaultProject: project.trim() || null,
      });
    },
    onSuccess: (c) => {
      invalidate();
      navigate(`/app/conversations/${c.conversationId}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pickFile = (f: File | undefined) => {
    if (!f) return;
    const isImg = /\.(png|jpe?g|webp)$/i.test(f.name);
    const isVid = /\.(mp4|mov|webm)$/i.test(f.name);
    const isTxt = /\.(txt|md|vtt|srt|csv)$/i.test(f.name);
    if (!isImg && !isVid && !isTxt) {
      return toast.error('Supported: .txt, .md, .vtt, .srt, .csv, screenshots (.png, .jpg, .webp), or screen recordings (.mp4, .mov, .webm)');
    }
    if (isVid && f.size > LIMITS.maxVideoUploadBytes) return toast.error('Screen recordings are limited to 50 MB');
    if (isImg && f.size > LIMITS.maxImageUploadBytes) return toast.error('Screenshots are limited to 10 MB');
    if (isTxt && f.size > LIMITS.maxUploadBytes) return toast.error('Text files are limited to 1 MB');
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    setFile(f);
    if (isImg || isVid) {
      setFilePreviewUrl(URL.createObjectURL(f));
      setText('');
    } else {
      setFilePreviewUrl(null);
      f.text().then((t) => setText(t.slice(0, LIMITS.maxConversationChars)));
    }
  };

  const pickAudio = (f: File | undefined) => {
    if (!f) return;
    if (!/\.(mp3|wav|m4a|webm|ogg)$/i.test(f.name)) return toast.error('Supported audio: .mp3, .wav, .m4a, .webm, .ogg');
    if (f.size > LIMITS.maxAudioUploadBytes) return toast.error('Audio files are limited to 25 MB');
    setAudioFile(f);
  };

  const stopRecording = () => {
    speechRef.current?.stop();
    speechRef.current = null;
    if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') mediaRecRef.current.stop();
    setRecording(false);
  };

  const toggleRecording = async () => {
    if (recording) {
      stopRecording();
      return;
    }
    const win = window as unknown as { SpeechRecognition?: new () => SpeechRecLike; webkitSpeechRecognition?: new () => SpeechRecLike };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onresult = (e) => {
        let added = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) added += e.results[i][0].transcript + ' ';
        }
        const clean = added.trim();
        if (!clean) return;
        const line = speakerTag.trim() ? `${speakerTag.trim()}: ${clean}` : clean;
        setText((prev) => `${prev ? `${prev.trimEnd()}\n` : ''}${line}`.slice(0, LIMITS.maxConversationChars));
      };
      rec.onerror = (e) => {
        toast.error(`Microphone error: ${e.error}`);
        setRecording(false);
      };
      rec.onend = () => setRecording(false);
      speechRef.current = rec;
      setAudioFile(null);
      setRecording(true);
      rec.start();
      return;
    }

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const chunks: BlobPart[] = [];
        const mr = new MediaRecorder(stream);
        mr.ondataavailable = (ev) => ev.data.size > 0 && chunks.push(ev.data);
        mr.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
          setAudioFile(new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type }));
          setRecording(false);
        };
        mediaRecRef.current = mr;
        mr.start();
        setRecording(true);
      } catch {
        toast.error('Microphone permission denied or unavailable.');
      }
      return;
    }

    toast.error('Live speech capture is not supported in this browser.');
  };

  const tooLong = text.length > LIMITS.maxConversationChars;
  const canSubmit =
    tab === 'upload'
      ? Boolean(file)
      : tab === 'audio'
        ? Boolean(audioFile) || (text.trim().length > 0 && !tooLong)
        : text.trim().length > 0 && !tooLong;
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Capture a conversation</h2>
          <p className="mt-1 text-sm text-zinc-500">PromiseGraph will find every commitment — you review them before anything is saved.</p>
        </div>

        <Card>
          <div className="flex gap-1 border-b border-zinc-100 px-3 pt-3">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cx(
                  '-mb-px flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-sm font-medium transition-colors',
                  tab === t.id ? 'border-brand-600 text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800',
                )}
              >
                {t.icon}
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </div>

          <div className="space-y-4 p-5">
            {tab === 'upload' ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  pickFile(e.dataTransfer.files[0]);
                }}
                className={cx(
                  'rounded-xl border-2 border-dashed px-6 py-10 text-center transition',
                  dragging ? 'border-brand-400 bg-brand-50/50' : 'border-zinc-200 bg-zinc-50/50',
                )}
              >
                <input
                  ref={fileInput}
                  type="file"
                  accept=".txt,.md,.vtt,.srt,.csv,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,image/*,video/*"
                  className="hidden"
                  onChange={(e) => pickFile(e.target.files?.[0])}
                />
                {file ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-center gap-3">
                      <FileText className="size-5 text-brand-600" />
                      <span className="text-sm font-medium">{file.name}</span>
                      <span className="text-xs text-zinc-400">
                        {file.size >= 1024 * 1024
                          ? `${(file.size / (1024 * 1024)).toFixed(2)} MB`
                          : `${(file.size / 1024).toFixed(1)} KB`}
                      </span>
                      <button
                        onClick={() => {
                          if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
                          setFilePreviewUrl(null);
                          setFile(null);
                          setText('');
                        }}
                        className="text-zinc-400 hover:text-zinc-700"
                        aria-label="Remove file"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    {filePreviewUrl && /\.(png|jpe?g|webp)$/i.test(file.name) && (
                      <img src={filePreviewUrl} alt="Screenshot preview" className="mx-auto max-h-64 rounded-lg border border-zinc-200 object-contain" />
                    )}
                    {filePreviewUrl && /\.(mp4|mov|webm)$/i.test(file.name) && (
                      <video src={filePreviewUrl} controls className="mx-auto max-h-64 rounded-lg border border-zinc-200 bg-black" />
                    )}
                  </div>
                ) : (
                  <>
                    <Upload className="mx-auto size-6 text-zinc-400" />
                    <p className="mt-2 text-sm font-medium text-zinc-700">Drop a document, screenshot, or screen recording</p>
                    <p className="mt-1 text-xs text-zinc-500">
                      Docs (.txt, .md, .vtt, .srt, .csv) · Screenshots (.png, .jpg, .webp) · Screen recordings (.mp4, .mov, .webm) · stored in {system?.fileStorage === 's3' ? 'Amazon S3' : 'local disk (dev)'}
                    </p>
                    <Button size="sm" className="mt-4" onClick={() => fileInput.current?.click()}>
                      Browse files
                    </Button>
                  </>
                )}
              </div>
            ) : null}

            {tab === 'audio' ? (
              <div className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-zinc-900">Voice & Meeting Audio</p>
                    <p className="text-xs text-zinc-500">
                      Dictate live with your mic, or upload an audio clip for speaker-diarized transcription via Amazon Transcribe.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={speakerTag}
                      onChange={(e) => setSpeakerTag(e.target.value)}
                      placeholder="Speaker (e.g. Alex)"
                      className="h-8 w-36 text-xs"
                    />
                    <Button
                      size="sm"
                      variant={recording ? 'danger' : 'primary'}
                      icon={recording ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
                      onClick={toggleRecording}
                    >
                      {recording ? 'Stop mic' : 'Start live mic'}
                    </Button>
                    <input
                      ref={audioInput}
                      type="file"
                      accept=".mp3,.wav,.m4a,.webm,.ogg,audio/*"
                      className="hidden"
                      onChange={(e) => pickAudio(e.target.files?.[0])}
                    />
                    <Button size="sm" icon={<Upload className="size-3.5" />} onClick={() => audioInput.current?.click()}>
                      Upload audio
                    </Button>
                  </div>
                </div>
                {audioFile && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AudioLines className="size-4 shrink-0 text-brand-600" />
                      <span className="truncate font-medium">{audioFile.name}</span>
                      <span className="text-xs text-zinc-400">{(audioFile.size / (1024 * 1024)).toFixed(2)} MB</span>
                    </div>
                    <button onClick={() => setAudioFile(null)} className="text-zinc-400 hover:text-zinc-700" aria-label="Remove audio">
                      <X className="size-4" />
                    </button>
                  </div>
                )}
                {audioFile && system?.fileStorage !== 's3' && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Audio file transcription uses Amazon S3 + Amazon Transcribe in AWS mode. Locally, remove the file and click <strong>Start live mic</strong> to dictate directly into the box below.
                  </p>
                )}
              </div>
            ) : null}

            {(tab !== 'upload' || (file && !filePreviewUrl)) && !(tab === 'audio' && audioFile) && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <Label htmlFor="conv-text">{tab === 'upload' ? 'Preview' : 'Conversation'}</Label>
                  {tab !== 'upload' && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" icon={<Sparkles className="size-3.5" />} onClick={() => { setText(DEMO); setTitle('Payments stand-up'); setProject('Project Alpha'); }}>
                        Demo conversation
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { setText(TRICKY); setTitle('Tricky examples'); }}>
                        Tricky examples
                      </Button>
                    </div>
                  )}
                </div>
                <Textarea
                  id="conv-text"
                  rows={tab === 'upload' ? 8 : 12}
                  value={text}
                  readOnly={tab === 'upload'}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={current.placeholder}
                  className="font-mono text-[13px]"
                />
                <div className="mt-1.5 flex justify-between text-[11px] text-zinc-400">
                  <span>Tip: “Name: message” lines let PromiseGraph attribute promises to the right person.</span>
                  <span className={cx(tooLong && 'font-medium text-rose-600')}>
                    {text.length.toLocaleString()} / {LIMITS.maxConversationChars.toLocaleString()}
                  </span>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="conv-title" hint="optional">Title</Label>
                <Input id="conv-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Sprint planning" maxLength={LIMITS.maxTitleChars} />
              </div>
              <div>
                <Label htmlFor="conv-date" hint={browserTimezone}>Conversation date</Label>
                <Input id="conv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </div>
              <div>
                <Label htmlFor="conv-project" hint="optional">Project</Label>
                <Input id="conv-project" list="capture-projects" value={project} onChange={(e) => setProject(e.target.value)} placeholder="e.g. Project Alpha" />
                <datalist id="capture-projects">
                  {projects.map((p) => (
                    <option key={p.projectId} value={p.name} />
                  ))}
                </datalist>
              </div>
            </div>
            <p className="text-xs text-zinc-400">Relative deadlines like “by Friday” are resolved from the conversation date, not today.</p>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-zinc-100 px-5 py-3">
            {system ? <ProviderBadge provider={system.aiProvider} modelId={system.modelId} /> : <span />}
            <Button variant="primary" disabled={!canSubmit || !date} loading={analyze.isPending} onClick={() => analyze.mutate()} icon={<Sparkles className="size-4" />}>
              Extract commitments
            </Button>
          </div>
        </Card>
      </div>

      <aside className="space-y-4 lg:pt-14">
        <Card>
          <CardHeader title="What counts as a promise?" />
          <ul className="space-y-2.5 px-5 py-4 text-[13px]">
            {[
              [true, '“I’ll send the deck by Friday.”'],
              [true, '“Action item: Priya to update the runbook.”'],
              [false, '“Can you review my PR?” — a question'],
              [false, '“We should refactor this.” — a suggestion'],
              [false, '“If I have time, I’ll look.” — conditional'],
              [false, '“I’m going to lunch.” — just a plan'],
            ].map(([ok, t]) => (
              <li key={t as string} className="flex gap-2">
                {ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-zinc-300" />}
                <span className={ok ? 'text-zinc-700' : 'text-zinc-500'}>{t}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent conversations" />
          {conversations.length === 0 ? (
            <p className="px-5 py-6 text-center text-sm text-zinc-400">Nothing captured yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {conversations.slice(0, 6).map((c) => (
                <li key={c.conversationId}>
                  <Link to={`/app/conversations/${c.conversationId}`} className="group flex items-center gap-3 px-5 py-3 hover:bg-zinc-50">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-800">{c.title}</p>
                      <p className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-400">
                        {timeAgo(c.createdAt)}
                        {c.isDemo && <Badge>Demo</Badge>}
                        {c.status === 'analyzed' && <Badge className="bg-amber-50 text-amber-700">Needs review</Badge>}
                        {c.status === 'failed' && <Badge className="bg-rose-50 text-rose-700">Failed</Badge>}
                      </p>
                    </div>
                    <ArrowRight className="size-3.5 text-zinc-300 group-hover:text-zinc-500" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}

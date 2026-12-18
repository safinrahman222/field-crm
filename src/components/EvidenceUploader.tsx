/**
 * Photo/document capture with security limits (§7.6, VIS-08, CUS-06).
 * - Allowed MIME types AND extensions are checked; no executables or HTML.
 * - Max 10 MB/file, max 10 files/visit.
 * - Files are stored in IndexedDB (blobs) and uploaded by the sync engine.
 */
import { useRef, useState } from 'react';
import {
  ALLOWED_FILE_EXT, ALLOWED_FILE_MIME, MAX_FILE_BYTES, MAX_FILES_PER_VISIT,
} from '../lib/constants';
import { AppError } from '../lib/errors';
import { putBlob } from '../sync/localDb';
import { newId } from '../repositories/_shared';
import { Button } from './Button';

interface QueuedFile {
  clientId: string;
  name: string;
  size: number;
}

interface EvidenceUploaderProps {
  onFilesQueued: (refs: QueuedFile[]) => void;
  maxFiles?: number;
  accept?: string;
}

/** File picker that validates and queues evidence blobs for deferred upload. */
export function EvidenceUploader({ onFilesQueued, maxFiles = MAX_FILES_PER_VISIT, accept = 'image/*,application/pdf' }: EvidenceUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [queued, setQueued] = useState<QueuedFile[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    setError(null);
    const files = Array.from(fileList);
    if (queued.length + files.length > maxFiles) {
      setError(`You can attach at most ${maxFiles} files.`);
      return;
    }
    const accepted: QueuedFile[] = [];
    for (const file of files) {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!ALLOWED_FILE_MIME.includes(file.type) || !ALLOWED_FILE_EXT.includes(extension)) {
        setError(`"${file.name}" is not an allowed file type. Use JPEG, PNG, WebP or PDF.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" is larger than 10 MB.`);
        continue;
      }
      const clientId = newId();
      // Storage contract: object name is a generated UUID filename; the sync
      // engine prefixes it with the signed-in user's id before uploading.
      await putBlob(clientId, file, `${clientId}.${extension}`);
      accepted.push({ clientId, name: file.name, size: file.size });
    }
    if (accepted.length > 0) {
      setQueued((previous) => [...previous, ...accepted]);
      // Pass ONLY the newly accepted files so callers enqueue each one once.
      onFilesQueued(accepted);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-ink">Photos & documents</h3>
          <p className="text-xs text-muted">JPEG, PNG, WebP or PDF · max 10 MB each · {maxFiles} files</p>
        </div>
        <Button variant="secondary" onClick={() => inputRef.current?.click()} icon={<span aria-hidden="true">＋</span>}>
          Add
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(event) => { void handleFiles(event.target.files); event.target.value = ''; }}
      />
      {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
      {queued.length === 0 ? (
        <p className="text-sm text-muted">No evidence attached yet.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {queued.map((file) => (
            <li key={file.clientId} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="truncate">{file.name}</span>
              <span className="text-muted">{(file.size / 1024).toFixed(0)} KB · queued</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Helper for screens that need a ready-made AppError for a rejected file. */
export function fileError(): AppError {
  return new AppError('FIL_001');
}

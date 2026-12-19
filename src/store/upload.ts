import { nanoid } from "nanoid";
import { toast } from "react-hot-toast";
import { proxy } from "valtio";
import type { Nodes } from "../../bknd-types";
import { IMAGE_PREVIEW_SIZE } from "../constants";
import { api } from "../lib/bknd";
import { fileExistsByName } from "../utils/file";
import { getImageThumbnail } from "../utils/get-image-thumbnail";
import { captureFrameFromTimestamp } from "../utils/get-video-frame";
import { getImageDimensions, getVideoDimensions } from "../utils/metadata";
import { getMimeTypeByExtension } from "../utils/mime";
import { uploadFileToBkndWithProgress } from "../utils/upload-with-progress";

export type FileWithId = {
  id: string;
  fileData: File;
};

type Progress = {
  percentage: number;
  totalBytes: number;
  totalTransfered: number;
};

export interface FileTask {
  id: string;
  name: string;
  type: "URL" | "FILE" | "CONVERT";
  path: string;
  size: number;
  progress: Progress;
  status: "pending" | "uploading" | "completed" | "error" | "converting";
  error?: string;
  /** When true the task will not be started by the queue until released. */
  held?: boolean;
  /** Internal: groups tasks belonging to the same startUpload/queueUrl call. */
  batchId?: string;
}

type TaskPayload = {
  type: "FILE" | "URL";
  fileData?: File;
  url?: string;
  folderId: string | null | undefined;
  onSucess?: (data: any) => void;
  onError?: (msg: string) => void;
};

type BatchInfo = {
  ids: string[];
  successes: number;
  errors: number;
  onFinish?: (info: {
    errorCount: number;
    hasError: boolean;
    sucessCount: number;
    completedSuccessfully: boolean;
  }) => void;
};

/* ------------------------------------------------------------------ */
/* Module-level state (kept outside the valtio proxy)                 */
/* ------------------------------------------------------------------ */

const taskPayloads = new Map<string, TaskPayload>();
const batches = new Map<string, BatchInfo>();

function newBatchId() {
  return nanoid();
}

/* ------------------------------------------------------------------ */
/* Per-task runners                                                   */
/* ------------------------------------------------------------------ */

async function runFileUpload(id: string, payload: TaskPayload) {
  const file = payload.fileData!;
  const folderId = payload.folderId;

  const fileExists = await fileExistsByName(file.name, folderId);
  if (fileExists) {
    uploadStore.tasks[id].status = "error";
    uploadStore.tasks[id].error = "File already exists in that folder";
    payload.onError?.("File already exists in that folder");
    return;
  }

  const ext =
    file.name.lastIndexOf(".") !== -1
      ? file.name.slice(file.name.lastIndexOf("."))
      : "";
  const filename = ext ? id + ext : id;

  if (!uploadStore.tasks[id]) return; // canceled

  uploadStore.tasks[id].status = "uploading";
  const metaUrl = URL.createObjectURL(file);

  try {
    const { data } = await uploadFileToBkndWithProgress({
      file,
      options: {
        filename,
        onProgress: ({ percentage }) => {
          uploadStore.tasks[id].progress.percentage = percentage;
        },
      },
    });
    if (uploadStore.tasks[id]) {
      uploadStore.tasks[id].status = "completed";
    }
    const mime = getMimeTypeByExtension(file.name);
    const meta: any = {};

    if (mime?.startsWith("video/")) {
      meta.fileType = "video";
      const video = await getVideoDimensions(metaUrl);
      meta.width = video.width;
      meta.height = video.height;
      meta.duration = video.duration;
      const user = api.getUser();
      if (user?.preferences?.generateVideoPreviews) {
        const thumbnail = await captureFrameFromTimestamp(
          metaUrl,
          file.name,
          20,
        ).catch(() => undefined);
        if (thumbnail) {
          const fileExt = ext;
          const filename = `preview_${nanoid()}${fileExt}`;
          await api.media.upload(thumbnail, { filename });
          meta.preview = filename;
        }
      }
    }

    if (mime?.startsWith("image/")) {
      meta.fileType = "image";
      const image = await getImageDimensions(metaUrl);
      meta.width = image.width;
      meta.height = image.height;
      const user = api.getUser();
      if (
        user?.preferences?.generateImagePreviews &&
        file.size > IMAGE_PREVIEW_SIZE
      ) {
        const thumbnail = await getImageThumbnail(metaUrl, file.name).catch(
          () => undefined,
        );
        if (thumbnail) {
          const fileExt = ext;
          const filename = `preview_${nanoid()}${fileExt}`;
          await api.media.upload(thumbnail, { filename });
          meta.preview = filename;
        }
      }
    }

    const user = api.getUser();
    const newNode = await api.data.createOne("nodes", {
      name: file.name,
      type: "FILE",
      users_id: user?.id as string,
      media_id: data.id as string,
      parent_id: folderId ?? undefined,
      mime_type: mime || "application/octet-stream",
      metadata: {
        size: file.size,
        ...(meta.fileType ? meta : undefined),
      },
    });
    payload.onSucess?.(newNode.data);
  } catch (error) {
    console.log({ error });
    const errMsg =
      error instanceof Error
        ? error.message
        : `Error Uploading ${file.name}`;
    if (uploadStore.tasks[id]) {
      uploadStore.tasks[id].status = "error";
      uploadStore.tasks[id].error = errMsg;
    }
    payload.onError?.(errMsg);
  } finally {
    URL.revokeObjectURL(metaUrl);
  }
}

async function runUrlUpload(id: string, task: FileTask, payload: TaskPayload) {
  const url = payload.url!;
  const folderId = payload.folderId;
  const name = task.name;
  const taskUpload = uploadStore.tasks[id];

  const _url = new URL(url);
  const lastPath = _url.pathname.lastIndexOf("/");
  const urlName = _url.pathname.slice(lastPath === -1 ? 0 : lastPath + 1);

  try {
    const progressResponse = await fetch("/api/media/upload-by-url", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ url, id, name: urlName, folderId }),
    });

    if (!progressResponse.body) return;
    uploadStore.tasks[id].status = "uploading";

    const reader = progressResponse.body.getReader();
    const decoder = new TextDecoder();
    let done = false;

    while (!done) {
      const { value, done: readingDone } = await reader.read();
      done = readingDone;
      if (done) {
        taskUpload.status = "completed";
      }

      if (value) {
        const chunk = decoder.decode(value, { stream: !done });
        const lines = chunk.split("\n");
        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const dataContent = JSON.parse(
                line.replace("data: ", "").trim(),
              );
              taskUpload.progress.percentage = dataContent.percentage ?? 0;
              taskUpload.progress.totalBytes = dataContent.totalBytes ?? 0;
              taskUpload.size = dataContent.totalBytes ?? 0;
              taskUpload.progress.totalTransfered =
                dataContent.receivedBytes ?? 0;
            } catch (error) {
              console.log(error, id);
            }
          }
        }
      }
    }
    payload.onSucess?.({ url, id, name: urlName, folderId });
  } catch (error) {
    const errMsg =
      error instanceof Error ? error.message : `Error Uploading ${name}`;
    taskUpload.status = "error";
    taskUpload.error = errMsg;
    payload.onError?.(errMsg);
  }
}

/* ------------------------------------------------------------------ */
/* Queue orchestration                                                */
/* ------------------------------------------------------------------ */

function markBatchDone(id: string) {
  const batch = batches.get(id);
  if (!batch) return;
  batches.delete(id);
  batch.onFinish?.({
    errorCount: batch.errors,
    hasError: batch.errors > 0,
    sucessCount: batch.successes,
    completedSuccessfully: batch.errors === 0 && batch.ids.length > 0,
  });
}

function taskFinished(id: string, succeeded: boolean) {
  const task = uploadStore.tasks[id];
  const batchId = task?.batchId;
  if (!batchId) return;
  const batch = batches.get(batchId);
  if (!batch) return;
  batch.ids = batch.ids.filter((x) => x !== id);
  if (succeeded) batch.successes += 1;
  else batch.errors += 1;
  if (batch.ids.length === 0) {
    markBatchDone(batchId);
  }
}

function runningCount() {
  return Object.values(uploadStore.tasks).filter(
    (t) => t.status === "uploading",
  ).length;
}

function _drain() {
  if (uploadStore.paused) return;
  const slots = uploadStore.concurrency - runningCount();
  if (slots <= 0) return;

  const pending = Object.values(uploadStore.tasks)
    .filter((t) => t.status === "pending" && !t.held)
    .slice(0, slots);

  for (const task of pending) {
    const payload = taskPayloads.get(task.id);
    if (!task || !payload) continue;
    uploadStore.tasks[task.id].status = "uploading";
    void (payload.type === "FILE"
      ? runFileUpload(task.id, payload)
      : runUrlUpload(task.id, task, payload)).then(() => {
        const t = uploadStore.tasks[task.id];
        taskFinished(task.id, t?.status === "completed");
        _drain();
      });
  }
}

export const uploadStore = proxy<{
  tasks: Record<string, FileTask>;
  concurrency: number;
  paused: boolean;

  setConcurrency: (n: number) => void;
  pauseQueue: () => void;
  resumeQueue: () => void;
  holdTask: (id: string) => void;
  releaseTask: (id: string) => void;
  toggleHold: (id: string) => void;

  queueUrl: (otp: {
    url: string;
    folderId?: string | null;
    onSucess?: (data: {
      url: string;
      id: string;
      name: string;
      folderId: string | null | undefined;
    }) => void;
    onFinish?: (info: {
      errorCount: number;
      hasError: boolean;
      sucessCount: number;
      completedSuccessfully: boolean;
    }) => void;
    onError?: (msg: string) => void;
  }) => void;

  startUpload: (opt: {
    files: FileWithId[];
    folderId?: string | null;
    concurrency?: number;
    onSucess?: (node: Omit<Nodes, "id"> & { id: string }) => void;
    onFinish?: (info: {
      errorCount: number;
      hasError: boolean;
      sucessCount: number;
      completedSuccessfully: boolean;
    }) => void;
    onError?: (msg: string) => void;
  }) => Promise<void>;

  beginVideoConvert: (opt: {
    name: string;
    id: string;
    resolution: string;
  }) => Promise<void>;
  cancelTask: (id: string) => void;

  clearCompleted: () => void;
  clearError: () => void;
}>({
  tasks: {},
  concurrency: 3,
  paused: false,

  setConcurrency: (n) => {
    uploadStore.concurrency = Math.max(1, n);
    _drain();
  },

  pauseQueue: () => {
    uploadStore.paused = true;
  },

  resumeQueue: () => {
    uploadStore.paused = false;
    _drain();
  },

  holdTask: (id) => {
    const t = uploadStore.tasks[id];
    if (t) t.held = true;
  },

  releaseTask: (id) => {
    const t = uploadStore.tasks[id];
    if (t) {
      t.held = false;
      _drain();
    }
  },

  toggleHold: (id) => {
    const t = uploadStore.tasks[id];
    if (t) {
      t.held = !t.held;
      if (!t.held) _drain();
    }
  },

  queueUrl: async ({ url, folderId, onSucess, onError, onFinish }) => {
    await api.verifyAuth();
    const user = api.getUser();

    if (!user) {
      toast.error("Unauthorized");
      return;
    }

    const _url = new URL(url);
    const lastPath = _url.pathname.lastIndexOf("/");
    const name = _url.pathname.slice(lastPath === -1 ? 0 : lastPath + 1);
    const id = nanoid();
    const batchId = newBatchId();

    const newTasks: FileTask = {
      id,
      type: "URL",
      name,
      path: _url.pathname,
      progress: { percentage: 0, totalBytes: 0, totalTransfered: 0 },
      size: 0,
      status: "pending",
      batchId,
    };
    Object.assign(uploadStore.tasks, { [id]: newTasks });

    const batch: BatchInfo = {
      ids: [id],
      successes: 0,
      errors: 0,
      onFinish,
    };
    batches.set(batchId, batch);

    taskPayloads.set(id, {
      type: "URL",
      url,
      folderId,
      onSucess: onSucess
        ? ((data) => onSucess(data)) as TaskPayload["onSucess"]
        : undefined,
      onError,
    });

    _drain();
  },

  async startUpload({
    files,
    folderId,
    concurrency,
    onSucess,
    onError,
    onFinish,
  }) {
    if (concurrency !== undefined) {
      uploadStore.concurrency = Math.max(1, concurrency);
    }

    await api.verifyAuth();
    const user = api.getUser();

    if (!user) {
      toast.error("Unauthorized");
      return;
    }

    const batchId = newBatchId();
    const newTasks: Record<string, FileTask> = {};
    const taskIds: string[] = [];

    files.forEach((data) => {
      const file = data.fileData;
      const id = data.id;

      taskIds.push(id);
      newTasks[id] = {
        id,
        name: file.name,
        path: file.webkitRelativePath || file.name,
        size: file.size,
        type: "FILE",
        progress: { percentage: 0, totalBytes: file.size, totalTransfered: 0 },
        status: "pending",
        batchId,
      };

      taskPayloads.set(id, {
        type: "FILE",
        fileData: file,
        folderId,
        onSucess: onSucess
          ? ((node) => onSucess(node)) as TaskPayload["onSucess"]
          : undefined,
        onError,
      });
    });

    Object.assign(uploadStore.tasks, newTasks);

    const batch: BatchInfo = {
      ids: taskIds,
      successes: 0,
      errors: 0,
      onFinish,
    };
    batches.set(batchId, batch);

    _drain();
  },

  beginVideoConvert: async ({ id, resolution, name }) => {
    const newTasks: FileTask = {
      id,
      name,
      type: "CONVERT",
      path: name,
      progress: { percentage: 0, totalBytes: 0, totalTransfered: 0 },
      size: 0,
      status: "converting",
    };
    Object.assign(uploadStore.tasks, { [id]: newTasks });
    const taskUpload = uploadStore.tasks[id];
    try {
      const convertResponse = await fetch("/api/convert", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify({
          id,
          resolution,
        }),
      });
      if (!convertResponse.body) return;
      const reader = convertResponse.body.getReader();
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: readingDone } = await reader.read();
        done = readingDone;
        if (done) {
          taskUpload.status = "completed";
        }

        if (value) {
          const chunk = decoder.decode(value, { stream: !done });
          const lines = chunk.split("\n");
          for (const line of lines) {
            if (line.startsWith("data: ")) {
              try {
                const dataContent = JSON.parse(
                  line.replace("data: ", "").trim(),
                );
                taskUpload.progress.percentage = dataContent.percentage ?? 0;
                taskUpload.progress.totalBytes = dataContent.totalBytes ?? 0;
                taskUpload.size = dataContent.totalBytes ?? 0;
                taskUpload.progress.totalTransfered =
                  dataContent.receivedBytes ?? 0;
              } catch (error) {
                console.log(error, id);
              }
            }
          }
        }
      }
    } catch (error) {
      taskUpload.status = "error";
    }
  },

  cancelTask(id: string) {
    const task = uploadStore.tasks[id];
    const batchId = task?.batchId;
    delete uploadStore.tasks[id];
    taskPayloads.delete(id);
    if (batchId) {
      const batch = batches.get(batchId);
      if (batch) {
        batch.ids = batch.ids.filter((x) => x !== id);
        if (batch.ids.length === 0) {
          batches.delete(batchId);
          batch.onFinish?.({
            errorCount: batch.errors,
            hasError: batch.errors > 0,
            sucessCount: batch.successes,
            completedSuccessfully: false,
          });
        }
      }
    }
  },

  clearCompleted() {
    Object.keys(uploadStore.tasks).forEach((id) => {
      if (uploadStore.tasks[id].status === "completed") {
        delete uploadStore.tasks[id];
        taskPayloads.delete(id);
      }
    });
  },

  clearError() {
    Object.keys(uploadStore.tasks).forEach((id) => {
      if (uploadStore.tasks[id].status === "error") {
        delete uploadStore.tasks[id];
        taskPayloads.delete(id);
      }
    });
  },
});

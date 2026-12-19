import { uploadStore } from "../store/upload";

export type { FileTask } from "../store/upload";

export { uploadStore };

export const uploadQueue = {
  tasks: () => Object.values(uploadStore.tasks),
  concurrency: () => uploadStore.concurrency,
  setConcurrency: (n: number) => uploadStore.setConcurrency(n),
  pauseQueue: () => uploadStore.pauseQueue(),
  resumeQueue: () => uploadStore.resumeQueue(),
  isPaused: () => uploadStore.paused,
  holdTask: (id: string) => uploadStore.holdTask(id),
  releaseTask: (id: string) => uploadStore.releaseTask(id),
  toggleHold: (id: string) => uploadStore.toggleHold(id),
  cancelTask: (id: string) => uploadStore.cancelTask(id),
  clearCompleted: () => uploadStore.clearCompleted(),
  clearError: () => uploadStore.clearError(),
};

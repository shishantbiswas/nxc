import { uploadStore } from "../store/upload";

export type { FileTask } from "../store/upload";

export { uploadStore };

export const uploadQueue = {
  tasks: () => Object.values(uploadStore.tasks),
  cancelTask: (id: string) => uploadStore.cancelTask(id),
  clearCompleted: () => uploadStore.clearCompleted(),
  clearError: () => uploadStore.clearError(),
};

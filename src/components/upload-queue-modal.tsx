import { Loader2, Minus, Pause, Play, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import { uploadStore } from "../lib/queue";
import { truncateText } from "../utils/truncate-text";
import { cn } from "../utils/cn";

export function UploadQueueModal({
  open = false,
  onClose,
}: {
  open?: boolean;
  onClose?: () => void;
}) {
  const [expanded, setExpanded] = useState(open);
  const [hideUploaded, setHideUploaded] = useState(false);

  useEffect(() => {
    if (open) setExpanded(true);
  }, [open]);

  const tasks = uploadStore.tasks;
  const taskList = Object.values(tasks);
  const filtered = hideUploaded
    ? taskList.filter((t) => t.status !== "completed")
    : taskList;
  const total = taskList.length;
  const active = taskList.filter((t) => t.status === "uploading").length;
  const held = taskList.filter((t) => t.held).length;

  const statusBadge = (task: (typeof taskList)[number]) => {
    if (task.held) {
      return <span className="badge badge-ghost badge-sm">Held</span>;
    }
    switch (task.status) {
      case "pending":
        return <span className="badge badge-ghost badge-sm">Pending</span>;
      case "converting":
        return (
          <span className="badge badge-info badge-sm gap-1">
            <Loader2 className="animate-spin" size={10} />
            Converting
          </span>
        );
      case "uploading":
        return (
          <span className="badge badge-info badge-sm gap-1">
            <Loader2 className="animate-spin" size={10} />
            Uploading
          </span>
        );
      case "completed":
        return <span className="badge badge-success badge-sm">Done</span>;
      case "error":
        return (
          <span
            className="badge badge-error badge-sm tooltip tooltip-error"
            data-tip={task.error}
          >
            <X size={10} />
            Failed
          </span>
        );
      default:
        return <span className="badge badge-ghost badge-sm">{task.status}</span>;
    }
  };

  return (
    <>
      {!expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className={cn(
            "fixed bottom-4 right-4 btn btn-circle btn-lg tooltip tooltip-top z-50",
            active > 0 ? "btn-info" : "",
            total > 0 && "relative",
          )}
          data-tip={`Uploads (${total})`}
          aria-label="Show uploads"
        >
          <Upload size={18} />
          {total > 0 && (
            <span className="badge badge-primary badge-sm absolute top-1 right-1 z-20">
              {total}
            </span>
          )}
        </button>
      )}

      {expanded && (
        <div
          className={cn(
            "fixed bottom-4 right-4 w-[480px] max-w-[92vw] h-[520px] max-h-[85vh] bg-base-100 border border-base-300/40 rounded-2xl shadow-2xl z-50 flex flex-col backdrop-blur-xl",
          )}
        >
          <div className="p-4 flex items-center justify-between gap-4 border-b border-base-300/20 bg-base-200/30 rounded-t-2xl">
            <div className="flex items-center gap-2">
              <Upload size={16} />
              <h2 className="font-semibold">Uploads</h2>
            </div>
            <div className="flex items-center gap-2">
              <label className="label text-xs">Concurrency</label>
              <select
                value={uploadStore.concurrency}
                onChange={(e) =>
                  uploadStore.setConcurrency(Number(e.target.value))
                }
                className="select select-sm w-12"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  uploadStore.paused
                    ? uploadStore.resumeQueue()
                    : uploadStore.pauseQueue()
                }
                className={cn(
                  "btn btn-ghost btn-square",
                  uploadStore.paused ? "btn-success" : "btn-warning",
                )}
                data-tip={uploadStore.paused ? "Resume queue" : "Pause queue"}
              >
                {uploadStore.paused ? (
                  <Play size={14} />
                ) : (
                  <Pause size={14} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="btn btn-ghost btn-square"
                data-tip="Shrink to floating button"
              >
                <Minus size={16} />
              </button>
            </div>
          </div>

          <div className="p-4 border-b border-base-300/20 flex items-center justify-between gap-4">
            <label className="label cursor-pointer flex items-center gap-2">
              <input
                type="checkbox"
                checked={hideUploaded}
                onChange={(e) => setHideUploaded(e.target.checked)}
                className="checkbox checkbox-sm"
              />
              Hide uploaded
            </label>
            <span className="text-xs text-base-content/60">
              {total} {total === 1 ? "upload" : "uploads"} • {active} uploading
              {held > 0 ? ` • ${held} held` : ""}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <p className="text-base-content/50">No uploads</p>
              </div>
            ) : (
              filtered.map((task) => (
                <div
                  key={task.id}
                  className="flex flex-col gap-2 p-3 rounded-lg bg-base-200/50 border border-base-300/20"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {truncateText(task.name, 26)}
                      </p>
                      <p className="text-xs text-base-content/60 truncate">
                        {task.path}
                      </p>
                    </div>
                    <span className="text-xs font-mono">
                      {task.progress.percentage}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <progress
                      className={cn(
                        "progress w-full",
                        task.status === "error"
                          ? "progress-error"
                          : task.status === "completed"
                            ? "progress-success"
                            : "progress-primary",
                      )}
                      value={task.progress.percentage}
                      max="100"
                    />
                    {statusBadge(task)}
                  </div>
                  <div className="flex items-center gap-1">
                    {task.status === "pending" || task.status === "uploading" ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            task.held
                              ? uploadStore.releaseTask(task.id)
                              : uploadStore.holdTask(task.id)
                          }
                          className="btn btn-ghost btn-xs btn-square"
                          data-tip={task.held ? "Release" : "Hold"}
                        >
                          {task.held ? (
                            <Play size={12} />
                          ) : (
                            <Pause size={12} />
                          )}
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => uploadStore.cancelTask(task.id)}
                      className="btn btn-ghost btn-xs btn-square text-error ml-auto"
                      data-tip="Remove"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-3 border-t border-base-300/20 flex items-center justify-between gap-2">
            {taskList.some((t) => t.status === "completed") && (
              <button
                type="button"
                onClick={() => uploadStore.clearCompleted()}
                className="btn btn-sm btn-ghost"
              >
                Clear completed
              </button>
            )}
            {taskList.some((t) => t.status === "error") && (
              <button
                type="button"
                onClick={() => uploadStore.clearError()}
                className="btn btn-sm btn-ghost"
              >
                Clear errors
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                onClose?.();
              }}
              className="btn btn-sm"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

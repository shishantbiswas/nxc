"use no memo";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Link,
  useNavigate,
  useRouteContext,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { Check, CloudUpload, File, Folder, FolderInput, InfoIcon, Trash, X } from "lucide-react";
import { nanoid } from "nanoid";
import { useDebounce } from "@uidotdev/usehooks";
import { useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FormProvider, useForm, useFormContext } from "react-hook-form";
import { useSnapshot } from "valtio/react";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import { type UploadSchema, uploadSchema } from "../schema/upload-schema";
import { modalStore } from "../store/modal";
import { uploadStore } from "../store/upload";
import { api } from "../lib/bknd";
import { getFilePreviewByMimeType } from "../lib/get-file-preview-by-mime-type";
import { cn } from "../utils/cn";
import { buildFolderTree, createDirectories } from "../utils/directory";
import { createFolder } from "../utils/folder";
import bytesToSize from "../utils/format-bytes";
import { truncateText } from "../utils/truncate-text";
import { useToast } from "./toast-provider";
import type { Nodes } from "../../bknd-types";

export function UnifiedModal() {
  const { type, targetNode } = useSnapshot(modalStore);
  const isOpen = type !== null;

  return (
    <dialog className={cn("modal", isOpen && "modal-open")}>
      {/** biome-ignore lint/a11y/noStaticElementInteractions: modal needs to be in focus */}
      <div
        tabIndex={-1}
        ref={(e) => e?.focus()}
        className="modal-box p-0 focus:outline-none"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            modalStore.setType(null);
            modalStore.setTargetNode(null);
          }
        }}
      >
        {type === "FILE:UPLOAD" || type === "FOLDER:UPLOAD" ? (
          <CreateForm type={type} />
        ) : type === "FILE:MOVE" || type === "FILE:DELETE" ? (
          <FileOps />
        ) : type === "SEARCH" ? (
          <Search />
        ) : type === "FILE:RENAME" ? (
          <Rename node={targetNode} />
        ) : type === "FILE:SHARE" ? (
          <Share node={targetNode} />
        ) : null}
      </div>
      <div className="modal-backdrop backdrop-blur-xs flex flex-col">
        <div></div>
        <button
          type="button"
          className="min-h-[calc(100%-3rem)]"
          onClick={() => {
            modalStore.setType(null);
            modalStore.setTargetNode(null);
          }}
        >
          close
        </button>
      </div>
    </dialog>
  );
}

/* ------------------------------------------------------------------ */
/* FILE:UPLOAD / FOLDER:UPLOAD                                        */
/* ------------------------------------------------------------------ */

export function CreateForm({ type }: { type: typeof modalStore.type }) {
  const sp = useSearch({ strict: false });
  const navigate = useNavigate();
  const router = useRouter();
  const toast = useToast();
  const { user } = useRouteContext({ from: "/_app" });
  const form = useForm({
    resolver: zodResolver(uploadSchema),
  });

  useEffect(() => {
    if (type && type === "FILE:UPLOAD") {
      form.setValue("create", "FILE");
    } else if (type && type === "FOLDER:UPLOAD") {
      form.setValue("create", "FOLDER");
    } else {
      form.reset();
    }
  }, [type, form]);

  const onSubmit = async (form: UploadSchema) => {
    const wakeLock = await navigator.wakeLock
      .request("screen")
      .catch(console.error);

    if (!user) {
      toast.error("User is required");
      return;
    }
    const folderId = sp.folderId ?? undefined;

    if (form.create === "FOLDER") {
      if (form.data.withFiles) {
        const files = form.data.files;
        const dirs = buildFolderTree(files);
        const { error, exists } = await createDirectories({
          root: dirs,
          folderId,
          createFn: async (name, files, folderId) => {
            const createdFolder = await createFolder({
              userId: user.id as string,
              folderId,
              folderName: name,
            });
            uploadStore.startUpload({
              files,
              folderId: createdFolder.folderId,
              onFinish: async () => {
                if (wakeLock) {
                  await wakeLock.release();
                }
              },
            });
            return createdFolder;
          },
        });
        if (error > 0) {
          toast.error("Error creating folders");
          return;
        }
        if (exists > 0) {
          toast.warning("Folder already exists");
          return;
        }
        toast.success("Created folders");

        toast.info("Added files to upload queue");
        modalStore.setType(null);
      } else {
        const folderName = form.data.folderName;
        const folder = await createFolder({
          folderId: folderId ?? undefined,
          folderName,
          userId: String(user.id),
        });

        toast[folder.type](folder.message, {
          duration: 3500,
        });

        navigate({
          to: ".",
          search: (pre) => ({
            ...pre,
            folderId: folder.folderId ?? undefined,
          }),
        });
        modalStore.setType(null);
      }
      return;
    }

    if (typeof form.data === "string") throw new Error(); // this shouldn't happen at all

    if (form.data.isUrl) {
      const url = form.data.url;
      uploadStore.queueUrl({
        url,
        folderId,
        onSucess: (data) => {
          toast.success(`${data.name} finished uploading`);
          router.invalidate();
        },
        onError: (error) => {
          toast.error(`${error} error uploading`);
          router.invalidate();
        },
        onFinish: async ({
          completedSuccessfully,
          errorCount,
          hasError,
          sucessCount,
        }) => {
          if (wakeLock) {
            await wakeLock.release();
          }
          if (hasError) {
            toast.error(`${errorCount} files failed`);
          }
          if (completedSuccessfully) {
            toast.success(`${sucessCount} files uploaded`);
          }
          router.invalidate();
        },
      });
      toast.info("Added to queue");
      modalStore.setType(null);
    } else {
      const files = form.data.files;
      uploadStore.startUpload({
        files,
        folderId,
        onSucess: (node) => {
          toast.success(`${truncateText(node.name, 24)} Uploaded sucessfully`);
          router.invalidate();
        },
        onError: (error) => {
          toast.error(`Error uploading: ${error}`);
          router.invalidate();
        },
        onFinish: async ({
          completedSuccessfully,
          errorCount,
          hasError,
          sucessCount,
        }) => {
          if (wakeLock) {
            await wakeLock.release();
          }
          if (hasError) {
            toast.error(`${errorCount} files failed`);
          }
          if (completedSuccessfully) {
            toast.success(`${sucessCount} files uploaded`);
          }
          router.invalidate();
        },
      });
      toast.info("Added to queue");
      modalStore.setType(null);
    }
  };

  if (!type) return null;
  const createType = type.split(":")[0] as "FILE" | "FOLDER";

  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(onSubmit)}
        className="flex flex-col gap-4 p-4"
      >
        <div className="form-control w-full">
          {["FILE:UPLOAD", "FOLDER:UPLOAD"].includes(type) && <FilesForm />}
        </div>

        <button
          type="submit"
          className={cn(
            "btn  gap-2  w-full",
            createType === "FILE" ? "btn-primary" : "btn-accent",
          )}
          disabled={form.formState.isSubmitting}
        >
          {createType === "FILE" ? <File size={16} /> : <Folder size={16} />}
          <p className="capitalize">Create {createType.toLocaleLowerCase()}</p>
        </button>
      </form>
    </FormProvider>
  );
}

function FilesForm() {
  const form = useFormContext<UploadSchema>();
  const type = form.watch("create");

  const usingUrl = form.watch("data.isUrl");
  const withFiles = form.watch("data.withFiles");

  const renderFileOrFolder = type === "FILE" ? !usingUrl : withFiles;

  // biome-ignore lint/suspicious/noExplicitAny: type narrowing is insufficient
  const urlErrorMessage = (form.formState?.errors?.data as any)?.url?.message;
  // biome-ignore lint/suspicious/noExplicitAny: type narrowing is insufficient
  const folderNameErrorMessage = (form.formState?.errors?.data as any)
    ?.folderName?.message;

  const errorMessage = urlErrorMessage || folderNameErrorMessage;

  return (
    <div>
      {renderFileOrFolder ? (
        <>
          <DropzoneInput />
          <FileFolderStaticAlert />
          <PreviewFiles />
          <p>{form.formState.errors.data?.message}</p>
        </>
      ) : (
        <>
          <label className="input w-full">
            {type === "FILE" && <span className="label">https://</span>}
            <input
              type="text"
              className=""
              placeholder={type === "FILE" ? "URL" : "Study Material"}
              {...form.register(
                type === "FILE" ? "data.url" : "data.folderName",
              )}
            />
          </label>
          {errorMessage && (
            <p className="label-text-alt text-error mt-2">{errorMessage}</p>
          )}
        </>
      )}
      <ToggleInput checked={renderFileOrFolder} />
    </div>
  );
}

function FileFolderStaticAlert() {
  const form = useFormContext<UploadSchema>();

  const type = form.watch("create");

  if (type === "FOLDER")
    return (
      <div className="text-xs alert-info alert-soft alert mt-2">
        <InfoIcon size={10} />
        <p>
          Want to upload just files ? <br />
          Use{" "}
          <button
            type="button"
            className="link"
            onClick={() => modalStore.setType("FILE:UPLOAD")}
          >
            Upload Files
          </button>{" "}
          to ignore folder structure and upload files only
        </p>
      </div>
    );

  return (
    <div className="text-xs alert-info alert-soft alert mt-2">
      <InfoIcon size={10} />
      <p>
        Uploading folders here will only upload it's file use{" "}
        <button
          type="button"
          className="link"
          onClick={() => modalStore.setType("FOLDER:UPLOAD")}
        >
          Upload Folder
        </button>{" "}
        to retain the folder structure
      </p>
    </div>
  );
}

function ToggleInput({ checked }: { checked: boolean }) {
  const form = useFormContext<UploadSchema>();
  const type = form.watch("create");

  return (
    <fieldset className="fieldset bg-base-100 border-base-300 rounded-box border p-4">
      <legend className="fieldset-legend">
        {type === "FILE" ? "Using URL" : "Upload Files"}
      </legend>
      <label className="label">
        <div className="toggle text-base-content">
          <input
            type="checkbox"
            defaultChecked={checked}
            {...form.register(
              type === "FILE" ? "data.isUrl" : "data.withFiles",
            )}
          />
          <X size={14} strokeWidth="4" />
          <Check size={14} strokeWidth="4" />
        </div>
        {type === "FILE" ? "Upload file from URL" : "Toggle dropzope"}
      </label>
    </fieldset>
  );
}

function DropzoneInput() {
  const form = useFormContext<UploadSchema>();
  const type = form.watch("create");

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (acceptedFiles) => {
      const currentFiles = form.getValues("data.files") || [];
      form.setValue(
        "data.files",
        [
          ...currentFiles,
          ...acceptedFiles.map((file) => ({
            id: nanoid(),
            fileData: file,
          })),
        ],
        {
          shouldValidate: true,
        },
      );
    },
  });

  return (
    <div
      {...getRootProps()}
      className={cn(
        "flex flex-col items-center justify-center w-full h-48 border-2 border-dashed rounded-lg cursor-pointer bg-base-200 border-base-300",
        isDragActive && "border-primary",
      )}
    >
      <div className="flex flex-col items-center justify-center pt-5 pb-6">
        <CloudUpload opacity={60} />
        <p className="mb-2 text-sm text-base-content/70">
          <span className="font-semibold">Click to upload</span> or drag and
          drop
        </p>
        <p className="text-xs text-base-content/50">SVG, PNG, JPG or GIF</p>
      </div>
      <input
        type="file"
        className="hidden"
        {...getInputProps(
          type === "FOLDER"
            ? ({
                webkitdirectory: "",
                directory: "",
                mozdirectory: "",
              } as React.InputHTMLAttributes<HTMLInputElement>)
            : {},
        )}
      />
    </div>
  );
}

function PreviewFiles() {
  const form = useFormContext<UploadSchema>();
  const files = form.watch("data.files");

  const removeFile = (idToRemove: string) => {
    const updatedFiles = files.filter((item) => item.id !== idToRemove);
    form.setValue("data.files", updatedFiles, { shouldValidate: true });
  };

  return (
    <div>
      {files?.length > 0 && (
        <ul className="list bg-base-100 rounded-box shadow-md mt-4 divide-y divide-base-200 max-h-[30vh] overflow-y-scroll">
          {files.map((file) => (
            <FileRow
              file={file}
              key={file.id}
              onRemove={() => removeFile(file.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function FileRow({
  file,
  onRemove,
}: {
  file: { id: string; fileData: File };
  onRemove: () => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (file.fileData.type.startsWith("image/")) {
      const objectUrl = URL.createObjectURL(file.fileData);
      setPreview(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
  }, [file.fileData]);

  const folderPath = file.fileData.webkitRelativePath
    .split("/")
    .slice(0, -1)
    .join("/");
  return (
    <li className="list-row flex items-center justify-between p-3">
      <div className="flex items-center gap-3 min-w-0">
        {preview ? (
          <img
            src={preview}
            alt={file.fileData.name}
            className="w-10 h-10 object-cover rounded-lg"
          />
        ) : (
          <div className="w-10 h-10 rounded-lg bg-base-300 flex items-center justify-center text-xs font-bold uppercase text-nowrap">
            {truncateText(file.fileData.name.split(".").pop() ?? "", 8) ||
              "file"}
          </div>
        )}
        <div className="min-w-0">
          <p className="text-sm font-medium truncate">{file.fileData.name}</p>
          <p className="text-xs text-base-content/60">
            {folderPath} | {bytesToSize(file.fileData.size)}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="btn btn-ghost btn-xs btn-square text-error"
      >
        ✕
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* FILE:MOVE / FILE:DELETE                                            */
/* ------------------------------------------------------------------ */

function FileOps() {
  const { type, selectedNodes, deletedNodes } = useSnapshot(modalStore);
  const [move, setMove] = useState<null | { id: string | null; name: string }>(
    null,
  );
  const router = useRouter();
  const { data } = useSWR(
    type === "FILE:MOVE" ? "FILE:MOVE" : null,
    async () => {
      const { data } = await api.data.readMany("nodes", {
        select: ["name", "id"],
        where: {
          type: "FOLDER",
        },
      });
      return data as { id: string; name: string }[];
    },
  );

  return (
    <div className="flex flex-col p-4">
      <h1 className="text-2xl font-semibold">Confirm Action</h1>
      <p className="text-sm opacity-70">
        Are you sure ? This actions can not be undone
      </p>
      {type === "FILE:MOVE" && (
        <fieldset className="fieldset text-sm my-4">
          <legend className="fieldset-legend">Folders</legend>
          <select
            defaultValue="Pick a Folder"
            className="select w-full "
            onChange={(e) => {
              if (e.target.value === "Home") {
                setMove({ id: null, name: "Home" });
              } else {
                setMove(
                  data?.find(
                    (ext) => ext.name === e.target.value,
                  ) || null,
                );
              }
            }}
          >
            <option disabled={true}>Pick a Folder</option>
            <option>Home</option>
            {data?.map((it) => (
              <option key={String(it.id)}>{it.name}</option>
            ))}
          </select>
        </fieldset>
      )}
      <div className="flex gap-2 justify-end mt-8">
        {type === "FILE:DELETE" && (
          <button
            type="button"
            className="btn btn-error"
            onClick={async () => {
              for (const node of deletedNodes) {
                await fetch("/api/delete", {
                  method: "POST",
                  body: JSON.stringify({
                    id: node.id,
                    type: node.type,
                  }),
                })
                  .then(null)
                  .catch(console.error);
              }
              toast(`${deletedNodes.length} Files/Folders deleted`);
              modalStore.setDeletedNodes([]);
              modalStore.setType(null);
              router.invalidate();
            }}
          >
            <Trash size={14} />
            Delete ({deletedNodes.length})
          </button>
        )}
        {move && (
          <button
            type="button"
            className="btn btn-info"
            onClick={async () => {
              const selfInsert = selectedNodes.includes(move.id ?? "");
              if (selfInsert) {
                toast.error("Can't move folder in itself");
                return;
              }

              await api.data
                .updateMany(
                  "nodes",
                  {
                    id: { $in: [...selectedNodes] },
                  },
                  // @ts-expect-error false positive
                  { parent_id: move.id },
                )
                .then(() => {
                  toast.success(
                    `Moved ${selectedNodes.length} Files/Folder`,
                  );
                  modalStore.setSelectedNodes([]);
                  modalStore.setType(null);
                  router.invalidate();
                })
                .catch(() => {
                  toast.error(
                    `Error moving ${selectedNodes.length} Files/Folder`,
                  );
                });
            }}
          >
            <FolderInput size={14} />
            Move
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            modalStore.setType(null);
          }}
        >
          <X size={14} />
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* SEARCH                                                             */
/* ------------------------------------------------------------------ */

function Search() {
  const [q, setQ] = useState<null | string>(null);
  const debouncedSearch = useDebounce<null | string>(q, 200);

  const { data, isLoading, error, isValidating } = useSWR(
    debouncedSearch,
    (term: string | null) =>
      fetch(`/api/search?q=${term}`).then(
        (e) =>
          e.json() as Promise<{
            result: (Omit<Nodes, "id"> & { id: string })[];
          }>,
      ),
  );

  const isPending = isLoading && isValidating;
  const { user } = useRouteContext({ from: "/_app" });
  return (
    <div className="flex flex-col gap-4 p-6 @container">
      <div className="flex justify-between">
        <h1 className="text-3xl opacity-80 font-semibold">Search</h1>
        <button
          type="button"
          className="btn btn-error btn-square"
          onClick={() => modalStore.setType(null)}
        >
          <X />
        </button>
      </div>
      <input
        type="text"
        className="input bg-neutral z-50 w-full sticky top-4"
        placeholder="Start typing to see results"
        onChange={(e) => {
          if (e.target.value.trim().length === 0) {
            setQ(null);
          }
          setQ(e.target.value);
        }}
      />
      <ul className="grid @sm:grid-cols-2 @3xl:grid-cols-3">
        {data?.result?.map(
          (node: Omit<Nodes, "id"> & { id: string }) => {
          const FilePreview = getFilePreviewByMimeType({
            user,
            node: node,
            previewClassName: "h-32! w-full object-cover rounded",
            iconClassName: "h-28! py-4 w-full object-cover rounded",
          });
          return (
            <li
              key={node.id}
              className="hover:bg-neutral/20 rounded-lg w-full group p-3"
            >
              <Link
                to="."
                search={(pre) => {
                  if (node.type === "FILE") {
                    return { ...pre, fileId: node.media_id };
                  }
                  return { ...pre, folderId: node.id };
                }}
                onClick={() => {
                  modalStore.setType(null);
                }}
              >
              {node.type === "FILE" ? (
                FilePreview
              ) : (
                <Folder className="h-22! my-7 w-full object-cover rounded" />
              )}
              <p className="truncate min-w-0 flex-1 mt-2 opacity-80 text-md">
                {truncateText(node.name, 24)}
              </p>
            </Link>
              </li>
          );
        })}

        {isPending && <div>Loading...</div>}
        {error && <div>{error}</div>}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* FILE:RENAME                                                        */
/* ------------------------------------------------------------------ */

function Rename({
  node,
}: {
  node: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(node?.name ?? "");

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!node || !name.trim()) {
          toast.error("name is required");
          return;
        }
        await api.data.updateOne("nodes", node.id, {
          name: name.trim(),
        });

        toast.success(`renamed to ${name}`);
        router.invalidate();
        modalStore.setType(null);
        modalStore.setTargetNode(null);
      }}
      className="flex flex-col gap-4 p-4 w-96"
    >
      <input
        type="text"
        defaultValue={node?.name}
        className="input w-full"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />

      <button type="submit" className="btn btn-primary capitalize w-full">
        Rename
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* FILE:SHARE                                                         */
/* ------------------------------------------------------------------ */

function Share({
  node,
}: {
  node: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const { user } = useRouteContext({ from: "/_app" });
  const [startDate, setStartDate] = useState<Date | null>(null);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!node || !user) return;

        await api.data.createOne("shared", {
          nodes_id: node.id,
          owner_id: user.id as string,
          receiver_id: user.id as string,
          token: nanoid(),
          valid_till: startDate ?? undefined,
        });
        toast.success(`${node.name} is now shared`);
        router.invalidate();
        modalStore.setType(null);
        modalStore.setTargetNode(null);
      }}
      className="flex flex-col gap-4 p-4 min-w-24"
    >
      <DatePicker
        selected={startDate}
        onChange={setStartDate}
        showTimeSelect
        timeFormat="HH:mm"
        dateFormat="MMMM d, yyyy h:mm aa"
        className="input w-full"
        popperClassName="w-96"
        calendarClassName="w-fit"
      />
      <button type="submit" className="btn btn-primary capitalize w-full">
        Share
      </button>
    </form>
  );
}

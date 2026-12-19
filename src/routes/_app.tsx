import {
  createFileRoute,
  Link,
  Outlet,
  redirect,
  useLocation,
} from "@tanstack/react-router";
import { useLocalStorage } from "@uidotdev/usehooks";
import {
  Folder,
  FolderPlus,
  House,
  Images,
  type LucideIcon,
  MenuIcon,
  Moon,
  Music,
  Plus,
  RotateCcwClock,
  Search,
  Settings,
  Sun,
  Trash,
  Upload,
  UploadCloud,
  User,
  Users,
  Video,
} from "lucide-react";
import { useState } from "react";
import { Drawer } from "vaul";
import { z } from "zod";
import { UnifiedModal } from "../components/unified-modal";
import { UploadQueueModal } from "../components/upload-queue-modal";
import Loading from "../components/loading";
import { PreviewFile } from "../components/preview";
import { Sidebar } from "../components/sidebar";
import { useTheme } from "../components/theme-provider";
import { api } from "../lib/bknd";
import { modalStore } from "../store/modal";
import { cn } from "../utils/cn";

export const Route = createFileRoute("/_app")({
  component: AppLayout,
  validateSearch: z.object({
    fileId: z.string().optional(),
    folderId: z.string().optional(),
    create: z.enum(["FOLDER", "FILE"]).optional(),
  }),
  pendingMs: 0,
  pendingComponent: () => <Loading className="h-[100vh]" />,
  beforeLoad: async ({ search }) => {
    const folderId = search.folderId;
    const user = await api.auth.me();

    if (!user.user?.email) {
      throw redirect({ to: "/admin/auth/login" as string });
    }

    let breadcrumbs: { id: string; name: string }[] = [];
    if (folderId) {
      const req = await fetch(
        `/api/data/breadcrumbs?folderId=${folderId}`,
      ).then(async (res) => await res.json());
      breadcrumbs = req.data as {
        id: string;
        name: string;
      }[];
    }

    return {
      user: user.user,
      breadcrumbs,
    };
  },
  head: ({ match }) => {
    const customIcon = match.context.user.preferences?.favicon;
    return {
      links: [
        {
          rel: "icon",
          href: customIcon ?? "/favicon.svg",
        },
      ],
    };
  },
});

function AppLayout() {
  const [sidebar] = useLocalStorage("sidebar", true);
  const [queueOpen, setQueueOpen] = useState(false);
  const { user } = Route.useRouteContext();
  return (
    <div className="min-w-screen min-h-screen">
      <img
        className="-z-50 absolute w-screen h-screen object-cover"
        src={user.preferences?.wallpaper ?? "/wallpaper/1.jpg"}
        alt=""
      />
      <main className="h-screen md:p-4 z-50">
        <div className=" md:h-[calc(100vh-2rem)]! flex bg-base-100/60 backdrop-blur-xl md:rounded-xl overflow-hidden">
          <Sidebar />
          <section className="w-full h-screen relative">
            <Topbar onOpenQueue={() => setQueueOpen(true)} />
            <div
              className={cn(
                "p-2 md:p-4 overflow-auto scrollbar-none md:h-[calc(100vh-9rem)] h-[calc(100vh-5.8rem)]",
                sidebar
                  ? "md:w-[calc(100vw-18rem)]"
                  : "md:w-[calc(100vw-6.5rem)]",
              )}
            >
              <Outlet />
            </div>
          </section>
        </div>
      </main>
      <MobileDock onOpenQueue={() => setQueueOpen(true)} />
      <PreviewFile />
      <UnifiedModal />
      <UploadQueueModal open={queueOpen} onClose={() => setQueueOpen(false)} />
    </div>
  );
}



function MobileDrawer({
  open,
  setOpen,
  onOpenQueue,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onOpenQueue?: () => void;
}) {
  return (
    <Drawer.Root open={open} onOpenChange={setOpen}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-base-content/40" />
        <Drawer.Content className="h-fit fixed bottom-0 left-0 right-0 outline-none z-500 bg-base-100 backdrop-blur-sm rounded-t-[10px]">
          <div className="p-4 flex-1">
            <div
              aria-hidden
              className="mx-auto w-12 h-1.5 flex-shrink-0 rounded-full bg-base-300 mb-8"
            />

            <nav className="flex-1 overflow-y-auto ">
              <h1 className="pl-6 font-semibold text-2xl mb-8">Menu</h1>
              <p></p>
              <ul className="grid space-y-4 transition-[grid-template-rows] duration-300 ease-out menu w-full">
                <DockLink
                  Icon={House}
                  link="/"
                  name="Home"
                  onClick={() => setOpen(false)}
                />
                <DockLink
                  Icon={Music}
                  link="/music"
                  name="Music"
                  onClick={() => setOpen(false)}
                />
                <DockLink
                  Icon={Video}
                  link="/video"
                  name="Video"
                  onClick={() => setOpen(false)}
                />
                <DockLink
                  Icon={Images}
                  link="/images"
                  name="Images"
                  onClick={() => setOpen(false)}
                />
                <DockLink
                  Icon={RotateCcwClock}
                  link="/recent"
                  name="Recently Added"
                  onClick={() => setOpen(false)}
                />
                <DockLink
                  Icon={Users}
                  onClick={() => setOpen(false)}
                  link="/shared"
                  name="Shared/Public"
                />
                <DockLink
                  Icon={UploadCloud}
                  onClick={() => {
                    setOpen(false);
                    onOpenQueue?.();
                  }}
                  link="/queue"
                  name="Uploads"
                />
                <DockLink
                  onClick={() => setOpen(false)}
                  Icon={User}
                  link="/account"
                  name="Account Management"
                />
                <DockLink
                  Icon={Trash}
                  link="/trash"
                  name="Trash"
                  onClick={() => setOpen(false)}
                  type="error"
                />
              </ul>
            </nav>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function DockLink({
  name,
  Icon,
  link,
  type,
  onClick,
}: {
  link: string;
  name: string;
  type?: "error" | "success";
  Icon: LucideIcon;
  onClick?: () => void;
}) {
  return (
    <li>
      <Link
        onClick={onClick}
        to={link}
        className={cn(
          "btn btn-ghost justify-start w-full gap-4",
          type === "error" ? "btn-error" : "",
        )}
      >
        <Icon size={16} />
        <p>{name}</p>
      </Link>
    </li>
  );
}

function MobileDock({
  onOpenQueue,
}: {
  onOpenQueue?: () => void;
}) {
  const localtion = useLocation();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="dock md:hidden rounded-none">
      <Link to="/" className={cn(localtion.pathname === "/" && "dock-active")}>
        <button
          type="button"
          className="flex flex-col gap-px items-center justify-center"
        >
          <House size={16} />
          <span className="dock-label">Home</span>
        </button>
      </Link>

      <Link
        to="/account"
        className={cn(localtion.pathname === "/account" && "dock-active")}
      >
        <button
          type="button"
          className="flex flex-col gap-px items-center justify-center"
        >
          <Settings size={16} />
          <span className="dock-label">Settings</span>
        </button>
      </Link>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex flex-col gap-px items-center justify-center"
      >
        <MenuIcon size={16} />
        <span className="dock-label">More</span>
      </button>
      <MobileDrawer
        open={isOpen}
        setOpen={setIsOpen}
        onOpenQueue={onOpenQueue}
      />
    </div>
  );
}

function Topbar({
  onOpenQueue,
}: {
  onOpenQueue: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const { breadcrumbs } = Route.useRouteContext();
  const [, setOpen] = useState(false);

  return (
    <div className="navbar w-full flex items-center border-b border-base-300/20 rounded-tr-xl sticky top-0">
      <div className="breadcrumbs text-sm ml-2 md:ml-4 flex-1">
        <ul>
          <li>
            <Link to="/">
              <Folder size={12} />
              Home
            </Link>
          </li>
          {breadcrumbs?.map(({ id, name }) => (
            <li key={id}>
              <Link
                to="."
                search={(pre) => ({
                  ...pre,
                  folderId: id,
                })}
              >
                <Folder size={12} />
                {name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex items-center justify-center gap-4">
        {/* <Link to="." search={(pre) => ({ ...pre, create: "FILE" })}> */}

        {/* Top-left actions dropdown: search, upload file, upload folder */}
        <div className="dropdown dropdown-hover dropdown-end">
          <button
            type="button"
            className="btn btn-sm btn-ghost hover:btn-soft btn-square"
            onClick={() => setOpen((o) => !o)}
            aria-label="More actions"
          >
            <Plus size={18} />
          </button>
          <ul
            tabIndex={-1}
            className="dropdown-content menu p-2 shadow bg-base-100 rounded-box w-52"
          >
            <li>
              <button
                type="button"
                className="btn btn-sm btn-ghost justify-start gap-4 w-full"
                onClick={() => {
                  setOpen(false);
                  modalStore.setType("SEARCH");
                }}
              >
                <Search size={14} />
                Search
              </button>
            </li>
            <li>
              <button
                type="button"
                className="btn btn-sm btn-ghost justify-start gap-4 w-full"
                onClick={() => {
                  setOpen(false);
                  modalStore.setType("FILE:UPLOAD");
                }}
              >
                <Upload size={14} />
                Upload File
              </button>
            </li>
            <li>
              <button
                type="button"
                className="btn btn-sm btn-ghost justify-start gap-4 w-full"
                onClick={() => {
                  setOpen(false);
                  modalStore.setType("FOLDER:UPLOAD");
                }}
              >
                <FolderPlus size={14} />
                New Folder
              </button>
            </li>
          </ul>
        </div>
        <button
          type="button"
          onClick={onOpenQueue}
          className="btn btn-sm btn-ghost hover:btn-soft btn-square tooltip tooltip-bottom"
          data-tip="Uploads"
        >
          <Upload size={14} />
        </button>
        <button
          type="button"
          onClick={() => {
            setTheme(theme === "light" ? "dark" : "light");
          }}
          className="btn btn-sm btn-ghost hover:btn-soft btn-square tooltip tooltip-bottom"
          data-tip="Theme"
        >
          {theme === "light" ? (
            <Sun className="size-5 swap-on" />
          ) : (
            <Moon className="size-5 swap-off" />
          )}
        </button>

        <Link to="/account">
          <button
            type="button"
            className="btn btn-sm btn-ghost hover:btn-soft btn-square tooltip tooltip-bottom tooltip-end"
            data-tip="Account"
          >
            <User className="size-5 swap-off" />
          </button>
        </Link>
      </div>
    </div>
  );
}

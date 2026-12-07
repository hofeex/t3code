import { ChevronDownIcon, FolderIcon, PlusIcon } from "lucide-react";
import { memo, useRef, useState, type DragEvent } from "react";

import { cn } from "~/lib/utils";
import {
  SIDEBAR_FOLDER_DRAG_TYPE,
  SIDEBAR_THREAD_DRAG_TYPE,
  sidebarCustomFolderRowId,
  sidebarFolderColorClass,
  type SidebarCustomFolderGroup,
  type SidebarDropPlace,
} from "../../customSidebarFolders";
import { Button } from "../ui/button";

/** Reads the thread a sidebar row drag carries, or null for any other drag. */
export function readSidebarThreadDrag(
  event: DragEvent,
): { environmentId: string; threadId: string } | null {
  const raw = event.dataTransfer.getData(SIDEBAR_THREAD_DRAG_TYPE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { environmentId?: unknown; threadId?: unknown };
    return typeof parsed.environmentId === "string" && typeof parsed.threadId === "string"
      ? { environmentId: parsed.environmentId, threadId: parsed.threadId }
      : null;
  } catch {
    return null;
  }
}

export function isSidebarThreadDrag(event: DragEvent) {
  return event.dataTransfer.types.includes(SIDEBAR_THREAD_DRAG_TYPE);
}

/**
 * A folder of the folder sidebar: chevron, folder, name, count, and `+` on hover. A chat dropped
 * on it moves in; a folder dropped on it lands above or below it.
 */
export const SidebarCustomFolderHeader = memo(function SidebarCustomFolderHeader(props: {
  folder: SidebarCustomFolderGroup;
  isRenaming: boolean;
  onToggle: (folderId: string) => void;
  onNewThread: (folder: SidebarCustomFolderGroup) => void;
  onContextMenu: (folder: SidebarCustomFolderGroup, position: { x: number; y: number }) => void;
  onCommitRename: (folderId: string, name: string) => void;
  onCancelRename: () => void;
  onDropThread: (folderId: string, threadId: string) => void;
  onDropFolder: (folderId: string, targetFolderId: string, place: SidebarDropPlace) => void;
}) {
  const { folder } = props;
  const rowId = sidebarCustomFolderRowId(folder.id);
  const [isDropTarget, setIsDropTarget] = useState(false);
  const [folderDropPlace, setFolderDropPlace] = useState<SidebarDropPlace | null>(null);
  const placeAt = (event: DragEvent<HTMLElement>): SidebarDropPlace => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
  };
  return (
    <li
      data-testid="sidebar-custom-folder"
      className="group/custom-folder relative mt-2 list-none first:mt-0"
      draggable={!props.isRenaming}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(SIDEBAR_FOLDER_DRAG_TYPE, folder.id);
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(SIDEBAR_FOLDER_DRAG_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          const place = placeAt(event);
          if (folderDropPlace !== place) setFolderDropPlace(place);
          return;
        }
        if (!isSidebarThreadDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (!isDropTarget) setIsDropTarget(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setIsDropTarget(false);
        setFolderDropPlace(null);
      }}
      onDragEnd={() => setFolderDropPlace(null)}
      onDrop={(event) => {
        setIsDropTarget(false);
        setFolderDropPlace(null);
        const draggedFolderId = event.dataTransfer.getData(SIDEBAR_FOLDER_DRAG_TYPE);
        if (draggedFolderId) {
          event.preventDefault();
          props.onDropFolder(draggedFolderId, folder.id, placeAt(event));
          return;
        }
        const dragged = readSidebarThreadDrag(event);
        if (dragged === null) return;
        event.preventDefault();
        props.onDropThread(folder.id, dragged.threadId);
      }}
    >
      {folderDropPlace !== null ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-2 z-30 h-0.5 rounded-full bg-primary",
            folderDropPlace === "before" ? "top-0" : "bottom-0",
          )}
        />
      ) : null}
      {props.isRenaming ? (
        <div className="flex h-8 w-full items-center gap-1.5 px-(--sidebar-row-content-inset)">
          <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-sidebar-muted-foreground" />
          <FolderIcon
            aria-hidden
            className={cn("size-3.5 shrink-0", sidebarFolderColorClass(folder.color))}
          />
          <FolderNameInput
            initialName={folder.name}
            onCommit={(name) => props.onCommitRename(folder.id, name)}
            onCancel={props.onCancelRename}
          />
        </div>
      ) : (
        <button
          type="button"
          role="treeitem"
          tabIndex={-1}
          data-sidebar-row={rowId}
          aria-expanded={!folder.collapsed}
          onClick={() => props.onToggle(folder.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            props.onContextMenu(folder, { x: event.clientX, y: event.clientY });
          }}
          className={cn(
            "flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            isDropTarget && "bg-sidebar-row-hover ring-1 ring-inset ring-primary/70",
          )}
        >
          <ChevronDownIcon
            aria-hidden
            className={cn(
              "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
              folder.collapsed && "-rotate-90",
            )}
          />
          <FolderIcon
            aria-hidden
            className={cn("size-3.5 shrink-0", sidebarFolderColorClass(folder.color))}
          />
          <span className="min-w-0 truncate text-sm font-semibold text-sidebar-foreground/85">
            {folder.name}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-sidebar-muted-foreground">
            {folder.threads.length}
          </span>
        </button>
      )}
      {props.isRenaming ? null : (
        <span className="absolute inset-y-0 right-1 flex items-center opacity-0 focus-within:opacity-100 group-hover/custom-folder:opacity-100 pointer-coarse:opacity-100">
          <Button
            data-sidebar-action-for={rowId}
            size="icon-xs"
            variant="ghost-muted"
            aria-label={`New thread in ${folder.name}`}
            onClick={() => props.onNewThread(folder)}
          >
            <PlusIcon aria-hidden />
          </Button>
        </span>
      )}
    </li>
  );
});

function FolderNameInput(props: {
  initialName: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(props.initialName);
  // Enter and Escape unmount the input, which can still fire a blur.
  const doneRef = useRef(false);
  const finish = (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (commit) props.onCommit(name);
    else props.onCancel();
  };
  return (
    <input
      autoFocus
      aria-label="Folder name"
      value={name}
      onChange={(event) => setName(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
      className="h-6 min-w-0 flex-1 rounded-sm border border-ring bg-transparent px-1 text-sm font-semibold text-sidebar-foreground outline-none"
    />
  );
}

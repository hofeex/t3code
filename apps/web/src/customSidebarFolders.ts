import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ContextMenuItem, SidebarCustomFolders } from "@t3tools/contracts";

import { getClientSettings, updateClientSettings } from "./hooks/useSettings";
import { randomUUID } from "./lib/utils";

// T3 Code Custom: the folder sidebar. Folders are the user's own and live in client settings.

/** The folder every thread without an own folder sits in. It can be renamed, never deleted. */
const GENERAL_FOLDER_ID = "general";

/** Drag data for a sidebar thread, read by folder headers, thread rows, and split panes. */
export const SIDEBAR_THREAD_DRAG_TYPE = "application/x-t3code-thread";
/** Drag data for a folder header, carrying the folder id. */
export const SIDEBAR_FOLDER_DRAG_TYPE = "application/x-t3code-folder";

export type SidebarDropPlace = "before" | "after";

/** Folder colors; the first is the default. Class names stay literal for Tailwind. */
export const SIDEBAR_FOLDER_COLORS = [
  { id: "green", label: "Green", className: "text-success-foreground" },
  { id: "blue", label: "Blue", className: "text-sky-400" },
  { id: "purple", label: "Purple", className: "text-violet-400" },
  { id: "pink", label: "Pink", className: "text-pink-400" },
  { id: "red", label: "Red", className: "text-red-400" },
  { id: "orange", label: "Orange", className: "text-orange-400" },
  { id: "yellow", label: "Yellow", className: "text-amber-300" },
  { id: "gray", label: "Gray", className: "text-muted-foreground" },
] as const;

export function sidebarFolderColorClass(color: string | undefined): string {
  return (
    SIDEBAR_FOLDER_COLORS.find((entry) => entry.id === color)?.className ??
    SIDEBAR_FOLDER_COLORS[0].className
  );
}

export interface SidebarCustomFolderGroup {
  readonly id: string;
  readonly name: string;
  readonly color: string | undefined;
  readonly isGeneral: boolean;
  readonly collapsed: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
}

export function sidebarCustomFolderRowId(folderId: string) {
  return `custom-folder:${folderId}`;
}

/** Folder ids top to bottom, the general folder included. */
function displayedFolderIds(config: SidebarCustomFolders): string[] {
  const ids = config.folders.map((folder) => folder.id);
  const generalIndex = Math.min(Math.max(config.generalIndex ?? ids.length, 0), ids.length);
  ids.splice(generalIndex, 0, GENERAL_FOLDER_ID);
  return ids;
}

function withFolderOrder(
  config: SidebarCustomFolders,
  ids: readonly string[],
): SidebarCustomFolders {
  const { generalIndex: _previous, ...rest } = config;
  const byId = new Map(config.folders.map((folder) => [folder.id, folder]));
  const generalIndex = ids.indexOf(GENERAL_FOLDER_ID);
  return {
    ...rest,
    folders: ids.flatMap((id) => byId.get(id) ?? []),
    ...(generalIndex >= 0 && generalIndex < ids.length - 1 ? { generalIndex } : {}),
  };
}

/** Threads the user placed keep their order; the rest lead the folder in the sidebar's order. */
function applyThreadOrder(
  threads: EnvironmentThreadShell[],
  order: readonly string[] | undefined,
): EnvironmentThreadShell[] {
  if (order === undefined || order.length === 0) return threads;
  const rank = new Map(order.map((threadId, index) => [threadId, index]));
  return [
    ...threads.filter((thread) => !rank.has(thread.id)),
    ...threads
      .filter((thread) => rank.has(thread.id))
      .sort((left, right) => rank.get(left.id)! - rank.get(right.id)!),
  ];
}

/** Pinned threads lead their folder; unknown folder ids fall back to the general folder. */
export function groupThreadsIntoCustomFolders(
  config: SidebarCustomFolders,
  pinnedThreads: readonly EnvironmentThreadShell[],
  activeThreads: readonly EnvironmentThreadShell[],
): SidebarCustomFolderGroup[] {
  const threadsByFolder = new Map<string, EnvironmentThreadShell[]>([[GENERAL_FOLDER_ID, []]]);
  for (const folder of config.folders) threadsByFolder.set(folder.id, []);
  for (const thread of [...pinnedThreads, ...activeThreads]) {
    const folderId = config.threadFolder[thread.id];
    const target =
      folderId !== undefined && threadsByFolder.has(folderId) ? folderId : GENERAL_FOLDER_ID;
    threadsByFolder.get(target)!.push(thread);
  }
  const foldersById = new Map(config.folders.map((folder) => [folder.id, folder]));
  return displayedFolderIds(config).map((id) => {
    const folder = foldersById.get(id);
    const threads = applyThreadOrder(threadsByFolder.get(id)!, config.threadOrder?.[id]);
    return folder
      ? {
          id,
          name: folder.name,
          color: folder.color,
          isGeneral: false,
          collapsed: folder.collapsed,
          threads,
        }
      : {
          id,
          name: config.generalName,
          color: config.generalColor,
          isGeneral: true,
          collapsed: config.generalCollapsed,
          threads,
        };
  });
}

function updateCustomFolders(update: (config: SidebarCustomFolders) => SidebarCustomFolders) {
  return updateClientSettings({
    sidebarCustomFolders: update(getClientSettings().sidebarCustomFolders),
  });
}

/** Adds a folder at the bottom (above the general one while that is last), holding `threadIds`. */
export function createCustomFolder(name: string, threadIds: readonly string[] = []): string {
  const id = randomUUID();
  void updateCustomFolders((config) => ({
    ...config,
    folders: [...config.folders, { id, name, collapsed: false }],
    threadFolder: {
      ...config.threadFolder,
      ...Object.fromEntries(threadIds.map((threadId) => [threadId, id])),
    },
  }));
  return id;
}

export function renameCustomFolder(folderId: string, name: string) {
  const trimmed = name.trim();
  if (trimmed.length === 0) return;
  void updateCustomFolders((config) =>
    folderId === GENERAL_FOLDER_ID
      ? { ...config, generalName: trimmed }
      : {
          ...config,
          folders: config.folders.map((folder) =>
            folder.id === folderId ? { ...folder, name: trimmed } : folder,
          ),
        },
  );
}

export function setCustomFolderColor(folderId: string, color: string) {
  void updateCustomFolders((config) =>
    folderId === GENERAL_FOLDER_ID
      ? { ...config, generalColor: color }
      : {
          ...config,
          folders: config.folders.map((folder) =>
            folder.id === folderId ? { ...folder, color } : folder,
          ),
        },
  );
}

/** The folder a thread sits in, for the split pane's folder chip. */
export function customFolderOfThread(
  config: SidebarCustomFolders,
  threadId: string,
): { readonly name: string; readonly color: string | undefined } {
  const folder = config.folders.find((entry) => entry.id === config.threadFolder[threadId]);
  return folder
    ? { name: folder.name, color: folder.color }
    : { name: config.generalName, color: config.generalColor };
}

/** Its threads go back to the general folder. */
export function deleteCustomFolder(folderId: string) {
  if (folderId === GENERAL_FOLDER_ID) return;
  void updateCustomFolders((config) => {
    const { [folderId]: _removed, ...threadOrder } = config.threadOrder ?? {};
    return withFolderOrder(
      {
        ...config,
        threadFolder: Object.fromEntries(
          Object.entries(config.threadFolder).filter(([, id]) => id !== folderId),
        ),
        threadOrder,
      },
      displayedFolderIds(config).filter((id) => id !== folderId),
    );
  });
}

/** The folder's place top to bottom, for the folder menu's Move up and Move down. */
export function customFolderPosition(config: SidebarCustomFolders, folderId: string) {
  const ids = displayedFolderIds(config);
  return { index: ids.indexOf(folderId), count: ids.length };
}

export function moveCustomFolder(folderId: string, offset: -1 | 1) {
  void updateCustomFolders((config) => {
    const ids = displayedFolderIds(config);
    const index = ids.indexOf(folderId);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= ids.length) return config;
    ids.splice(index, 1);
    ids.splice(target, 0, folderId);
    return withFolderOrder(config, ids);
  });
}

/** Drops a dragged folder before or after another one. */
export function dropCustomFolder(
  folderId: string,
  targetFolderId: string,
  place: SidebarDropPlace,
) {
  if (folderId === targetFolderId) return;
  void updateCustomFolders((config) => {
    const ids = displayedFolderIds(config);
    if (!ids.includes(folderId) || !ids.includes(targetFolderId)) return config;
    const rest = ids.filter((id) => id !== folderId);
    rest.splice(rest.indexOf(targetFolderId) + (place === "after" ? 1 : 0), 0, folderId);
    return withFolderOrder(config, rest);
  });
}

/**
 * Drops a dragged thread before or after a thread of `folderId`, moving it into that folder.
 * `folderThreadIds` is the folder's thread order as shown; it becomes the folder's own order.
 */
export function dropThreadInCustomFolder(
  threadId: string,
  folderId: string,
  folderThreadIds: readonly string[],
  targetThreadId: string,
  place: SidebarDropPlace,
) {
  if (threadId === targetThreadId) return;
  const order = folderThreadIds.filter((id) => id !== threadId);
  const targetIndex = order.indexOf(targetThreadId);
  if (targetIndex < 0) return;
  order.splice(targetIndex + (place === "after" ? 1 : 0), 0, threadId);
  void updateCustomFolders((config) => {
    const threadFolder = { ...config.threadFolder };
    if (folderId === GENERAL_FOLDER_ID) delete threadFolder[threadId];
    else threadFolder[threadId] = folderId;
    return {
      ...config,
      threadFolder,
      threadOrder: { ...config.threadOrder, [folderId]: order },
    };
  });
}

export function toggleCustomFolder(folderId: string) {
  void updateCustomFolders((config) =>
    folderId === GENERAL_FOLDER_ID
      ? { ...config, generalCollapsed: !config.generalCollapsed }
      : {
          ...config,
          folders: config.folders.map((folder) =>
            folder.id === folderId ? { ...folder, collapsed: !folder.collapsed } : folder,
          ),
        },
  );
}

export function moveThreadsToCustomFolder(threadIds: readonly string[], folderId: string) {
  void updateCustomFolders((config) => {
    const threadFolder = { ...config.threadFolder };
    for (const threadId of threadIds) {
      if (folderId === GENERAL_FOLDER_ID) delete threadFolder[threadId];
      else threadFolder[threadId] = folderId;
    }
    return { ...config, threadFolder };
  });
}

/** The project of the folder's newest thread, so its `+` starts work where the folder works. */
export function newestThreadInFolder(
  folder: SidebarCustomFolderGroup,
): EnvironmentThreadShell | null {
  let newest: EnvironmentThreadShell | null = null;
  for (const thread of folder.threads) {
    if (newest === null || thread.createdAt > newest.createdAt) newest = thread;
  }
  return newest;
}

type MoveToFolderMenuId = "move-to-folder" | `move-to-folder:${string}`;
const MOVE_TO_FOLDER_PREFIX = "move-to-folder:";
const NEW_FOLDER_CHOICE = `${MOVE_TO_FOLDER_PREFIX}new`;
export const NEW_FOLDER_NAME = "Neuer Ordner";

export function isMoveToFolderChoice(value: string): value is MoveToFolderMenuId {
  return value === "move-to-folder" || value.startsWith(MOVE_TO_FOLDER_PREFIX);
}

/** The thread menu's "Move to folder" submenu; none while the folder sidebar is off. */
export function moveToFolderMenuItems(
  threadIds: readonly string[],
): ContextMenuItem<MoveToFolderMenuId>[] {
  const settings = getClientSettings();
  if (!settings.folderSidebarEnabled) return [];
  const config = settings.sidebarCustomFolders;
  const knownIds = new Set(config.folders.map((folder) => folder.id));
  const currentIds = new Set(
    threadIds.map((threadId) => {
      const folderId = config.threadFolder[threadId];
      return folderId !== undefined && knownIds.has(folderId) ? folderId : GENERAL_FOLDER_ID;
    }),
  );
  const current = currentIds.size === 1 ? [...currentIds][0] : null;
  const item: ContextMenuItem<MoveToFolderMenuId> = {
    id: "move-to-folder",
    label: threadIds.length > 1 ? `Move to folder (${threadIds.length})` : "Move to folder",
    icon: "folder",
    separatorBefore: true,
    children: [
      ...[
        ...config.folders.map((folder) => ({ id: folder.id, name: folder.name })),
        { id: GENERAL_FOLDER_ID, name: config.generalName },
      ].map((folder) => ({
        id: `${MOVE_TO_FOLDER_PREFIX}${folder.id}` as const,
        label: folder.name,
        checked: current === folder.id,
      })),
      { id: NEW_FOLDER_CHOICE, label: "New folder…", icon: "folder-plus", separatorBefore: true },
    ],
  };
  return [item];
}

/** Applies a "Move to folder" pick. Returns the id of a folder it created, for renaming. */
export function applyMoveToFolderChoice(
  choice: MoveToFolderMenuId,
  threadIds: readonly string[],
): string | null {
  if (choice === "move-to-folder") return null;
  if (choice === NEW_FOLDER_CHOICE) {
    return createCustomFolder(NEW_FOLDER_NAME, threadIds);
  }
  moveThreadsToCustomFolder(threadIds, choice.slice(MOVE_TO_FOLDER_PREFIX.length));
  return null;
}

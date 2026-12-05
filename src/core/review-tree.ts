import path from 'node:path';
import type { ReviewFile, ReviewRequest, ReviewState } from './review';
import type { ReviewConversation } from './review-conversations';
import { fileConversations, hasManualConversationLink, hasUnassignedCaptures, reviewGroup } from './review-groups';

export type ReviewViewMode = 'list' | 'tree';
export interface ReviewNode {
  id: string;
  kind: 'group' | 'folder' | 'file';
  label: string;
  path?: string;
  request: ReviewRequest;
  files: ReviewFile[];
  children: ReviewNode[];
  conversation?: string;
  provider?: ReviewConversation['provider'];
  canLink?: boolean;
  canUnlink?: boolean;
}
export function reviewViewMode(value: unknown, fallback: unknown = 'list'): ReviewViewMode {
  return value === 'tree' || value === 'list' ? value : fallback === 'tree' ? 'tree' : 'list';
}
/** IDs deliberately exclude the revision and view mode so passive captures preserve expansion. */
export function reviewTree(project: string, review: ReviewState, mode: ReviewViewMode, selected?: string, available: string[] = []): ReviewNode[] {
  const groups = new Map<string, ReviewFile[]>();
  for (const file of review.files) {
    const key = reviewGroup(file);
    const files = groups.get(key) ?? []; files.push(file); groups.set(key, files);
  }
  const rank = (key: string) => key === selected ? -1 : key === 'shared' ? 1 : key === 'unassigned' ? 2 : 0;
  const compare = (a: ReviewNode, b: ReviewNode) => Number(a.kind === 'file') - Number(b.kind === 'file') || a.label.localeCompare(b.label) || (a.path ?? '').localeCompare(b.path ?? '');
  return [...groups].sort(([a], [b]) => rank(a) - rank(b)).map(([group, files]) => {
    const source = files.flatMap(fileConversations)[0];
    const named = group !== 'shared' && group !== 'unassigned';
    const request = { project, revision: review.revision, group };
    const id = JSON.stringify([project, group]);
    const root: ReviewNode = { id, kind: 'group', label: named ? source!.title : group === 'shared' ? 'Shared' : 'Unassigned', request, files, children: [], conversation: named && available.includes(group) ? group : undefined, canLink: files.some(hasUnassignedCaptures), canUnlink: files.some(hasManualConversationLink) };
    if (named) root.provider = source!.provider;
    const folders = new Map<string, ReviewNode>();
    for (const file of files) {
      let parent = root;
      if (mode === 'tree') {
        const segments = file.path.split('/').slice(0, -1);
        for (let i = 0; i < segments.length; i++) {
          const folderPath = segments.slice(0, i + 1).join('/');
          let folder = folders.get(folderPath);
          if (!folder) {
            folder = { id: JSON.stringify([project, group, 'folder', folderPath]), kind: 'folder', label: segments[i]!, path: folderPath, request, files: [], children: [] };
            folders.set(folderPath, folder); parent.children.push(folder);
          }
          folder.files.push(file); parent = folder;
        }
      }
      parent.children.push({ id: JSON.stringify([project, group, 'file', file.path]), kind: 'file', label: path.posix.basename(file.path), path: file.path, request: { ...request, file: file.path }, files: [file], children: [], canLink: hasUnassignedCaptures(file), canUnlink: hasManualConversationLink(file) });
    }
    const sort = (node: ReviewNode) => { node.children.sort(compare); for (const child of node.children) sort(child); };
    sort(root); return root;
  });
}

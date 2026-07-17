import { ChevronDown, ChevronRight, File, Folder, FolderOpen } from "lucide-react";
import { useState } from "react";
import type { TreeNode } from "../lib/types";

interface FileTreeProps {
  nodes: TreeNode[];
  onOpenFile: (path: string) => void;
  depth?: number;
}

export function FileTree({ nodes, onOpenFile, depth = 0 }: FileTreeProps) {
  return (
    <div className="file-tree">
      {nodes.map((node) => <FileTreeNode key={node.path} node={node} onOpenFile={onOpenFile} depth={depth} />)}
    </div>
  );
}

function FileTreeNode({ node, onOpenFile, depth }: { node: TreeNode; onOpenFile: (path: string) => void; depth: number }) {
  const [open, setOpen] = useState(depth < 1);
  const isDirectory = node.type === "directory";

  return (
    <div>
      <button
        className="file-tree-row"
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        onClick={() => isDirectory ? setOpen((value) => !value) : onOpenFile(node.path)}
        title={node.path}
      >
        {isDirectory ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="tree-spacer" />}
        {isDirectory ? (open ? <FolderOpen size={14} /> : <Folder size={14} />) : <File size={13} />}
        <span>{node.name}</span>
      </button>
      {isDirectory && open && node.children && <FileTree nodes={node.children} onOpenFile={onOpenFile} depth={depth + 1} />}
    </div>
  );
}

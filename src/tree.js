'use strict';

/** Builds a folder tree. A folder whose only child is a folder is joined with it ("a/b"). */
function buildTree(files) {
  const root = { dirs: new Map(), files: [] };
  for (const file of files) {
    const names = file.path.split('/').slice(0, -1);
    let node = root;
    for (const name of names) {
      if (!node.dirs.has(name)) node.dirs.set(name, { dirs: new Map(), files: [] });
      node = node.dirs.get(name);
    }
    node.files.push(file);
  }
  return toNodes(root, '');
}

function toNodes(node, prefix) {
  const dirs = [...node.dirs].map(([name, dir]) => {
    let label = name;
    while (dir.files.length === 0 && dir.dirs.size === 1) {
      const [childName, child] = [...dir.dirs][0];
      label += `/${childName}`;
      dir = child;
    }
    const path = prefix + label;
    return { kind: 'dir', label, path, children: toNodes(dir, `${path}/`) };
  });
  dirs.sort((a, b) => a.label.localeCompare(b.label));
  const files = node.files.map((file) => ({ kind: 'file', label: file.path.split('/').pop(), file }));
  files.sort((a, b) => a.label.localeCompare(b.label));
  return [...dirs, ...files];
}

/** Every changed file in or below a node. */
function filesOf(node) {
  return node.kind === 'file' ? [node.file] : node.children.flatMap(filesOf);
}

module.exports = { buildTree, filesOf };
